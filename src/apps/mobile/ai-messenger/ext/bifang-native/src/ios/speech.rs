//! Native iOS Speech Recognition bridge (`SFSpeechRecognizer` + `AVAudioEngine`).
//!
//! Boundary guarantees:
//! - `permission()` is strictly read-only and NEVER triggers an OS prompt.
//! - `start()` requests Speech + Microphone authorization ONLY when the user taps the mic button.
//! - Live partial & final transcripts flow through `EventHub` (`NativeEvent::SpeechState`)
//!   directly into the composer draft — NEVER auto-sending any message.

use crate::events::{EventHub, NativeEvent};
use anyhow::{anyhow, Result};
use block2::RcBlock;
use objc2::rc::Retained;
use objc2::runtime::Bool;
use objc2::AnyThread;
use objc2_avf_audio::{
    AVAudioEngine, AVAudioPCMBuffer, AVAudioSession, AVAudioSessionCategoryOptions,
    AVAudioSessionCategoryRecord, AVAudioSessionModeMeasurement, AVAudioSessionSetActiveOptions,
    AVAudioTime,
};
use objc2_foundation::{NSError, NSLocale, NSString};
use objc2_speech::{
    SFSpeechAudioBufferRecognitionRequest, SFSpeechRecognitionResult, SFSpeechRecognitionTask,
    SFSpeechRecognizer, SFSpeechRecognizerAuthorizationStatus,
};
use std::ptr::NonNull;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tokio::sync::oneshot;

struct ActiveSpeech {
    session_id: u64,
    power: Arc<AtomicU32>,
    engine: Retained<AVAudioEngine>,
    request: Retained<SFSpeechAudioBufferRecognitionRequest>,
    task: Retained<SFSpeechRecognitionTask>,
    latest_text: Arc<Mutex<String>>,
}

// Safety: `ActiveSpeech` is only accessed while holding `ACTIVE_SPEECH`'s mutex and
// Apple's `AVAudioEngine` / `SFSpeechRecognitionTask` stop/cancel methods are safe to call
// from background control threads.
unsafe impl Send for ActiveSpeech {}

struct SendRequest(Retained<SFSpeechAudioBufferRecognitionRequest>);
unsafe impl Send for SendRequest {}
unsafe impl Sync for SendRequest {}

// A stop during iOS permission prompts invalidates the pending start.
static REQUESTED: AtomicU64 = AtomicU64::new(0);

static ACTIVE_SPEECH: OnceLock<Mutex<Option<ActiveSpeech>>> = OnceLock::new();

fn active_slot() -> &'static Mutex<Option<ActiveSpeech>> {
    ACTIVE_SPEECH.get_or_init(|| Mutex::new(None))
}

/// Read-only Speech authorization status check. Never triggers an OS prompt.
pub fn permission() -> String {
    let status = unsafe { SFSpeechRecognizer::authorizationStatus() };
    if status == SFSpeechRecognizerAuthorizationStatus::NotDetermined {
        "undetermined".to_string()
    } else if status == SFSpeechRecognizerAuthorizationStatus::Denied {
        "denied".to_string()
    } else if status == SFSpeechRecognizerAuthorizationStatus::Restricted {
        "restricted".to_string()
    } else if status == SFSpeechRecognizerAuthorizationStatus::Authorized {
        "authorized".to_string()
    } else {
        "unknown".to_string()
    }
}

async fn ensure_speech_and_mic_access() -> Result<()> {
    let status = unsafe { SFSpeechRecognizer::authorizationStatus() };
    if status == SFSpeechRecognizerAuthorizationStatus::Denied
        || status == SFSpeechRecognizerAuthorizationStatus::Restricted
    {
        return Err(anyhow!("未获得语音识别权限，请在 iPhone 设置中允许毕方使用语音识别。"));
    }
    if status == SFSpeechRecognizerAuthorizationStatus::NotDetermined {
        let (tx, rx) = oneshot::channel();
        {
            let tx = Mutex::new(Some(tx));
            let block = RcBlock::new(move |next: SFSpeechRecognizerAuthorizationStatus| {
                if let Some(tx) = tx.lock().unwrap().take() {
                    let _ = tx.send(next == SFSpeechRecognizerAuthorizationStatus::Authorized);
                }
            });
            unsafe {
                SFSpeechRecognizer::requestAuthorization(&block);
            }
        }
        let granted = rx.await.unwrap_or(false);
        if !granted {
            return Err(anyhow!("未允许语音识别权限，无法开始语音输入。"));
        }
    }

    let (mic_tx, mic_rx) = oneshot::channel();
    {
        let session = unsafe { AVAudioSession::sharedInstance() };
        let mic_tx = Mutex::new(Some(mic_tx));
        let block = RcBlock::new(move |granted: Bool| {
            if let Some(tx) = mic_tx.lock().unwrap().take() {
                let _ = tx.send(granted.as_bool());
            }
        });
        #[allow(deprecated)]
        unsafe {
            session.requestRecordPermission(&block);
        }
    }
    let mic_ok = mic_rx.await.unwrap_or(false);
    if !mic_ok {
        return Err(anyhow!("未获得麦克风权限，请在 iPhone 设置中允许毕方使用麦克风。"));
    }
    Ok(())
}

// No allocations, locks or UI callbacks on the audio render thread. Only
// retain peak mean-square power between reads, never the microphone samples.
fn meter(buffer: &AVAudioPCMBuffer, power: &AtomicU32) {
    unsafe {
        let frames = buffer.frameLength() as usize;
        let channels = buffer.floatChannelData();
        if frames == 0 || channels.is_null() {
            return;
        }
        // AVAudioPCMBuffer guarantees frameLength readable frames per channel
        // at its reported stride, including interleaved input.
        let samples = (*channels).as_ptr();
        let stride = buffer.stride();
        let mut sum = 0.0_f32;
        for i in 0..frames {
            let sample = *samples.add(i * stride);
            sum += sample * sample;
        }
        if sum.is_finite() {
            // Positive IEEE-754 floats have the same ordering as their bits.
            power.fetch_max((sum / frames as f32).to_bits(), Ordering::Relaxed);
        }
    }
}

pub fn level() -> f64 {
    let slot = active_slot().lock().unwrap();
    let Some(active) = slot.as_ref() else { return 0.0 };
    let power = f32::from_bits(active.power.swap(0, Ordering::Relaxed)) as f64;
    // Speech range of -55 to -10 dBFS. Silence maps to a flat baseline.
    ((10.0 * power.log10() + 55.0) / 45.0).clamp(0.0, 1.0)
}

fn teardown_active(session: Option<u64>) -> String {
    let prev = {
        let mut slot = active_slot().lock().unwrap();
        if session.is_some() && slot.as_ref().map(|s| s.session_id) != session {
            return String::new();
        }
        slot.take()
    };
    let Some(active) = prev else {
        return String::new();
    };
    unsafe {
        active.engine.stop();
        let input = active.engine.inputNode();
        input.removeTapOnBus(0);
        active.request.endAudio();
        active.task.cancel();
        let session = AVAudioSession::sharedInstance();
        let _ = session.setActive_withOptions_error(
            false,
            AVAudioSessionSetActiveOptions::NotifyOthersOnDeactivation,
        );
    }
    active.latest_text.lock().unwrap().clone()
}

pub fn request(session_id: u64) {
    REQUESTED.store(session_id, Ordering::Release);
}

pub async fn start(locale: Option<String>, session_id: u64, events: Arc<EventHub>) -> Result<()> {
    ensure_speech_and_mic_access().await?;
    // A second request can finish its permission prompt while the first is
    // setting up its audio tap. Only the latest session may own the engine.
    static START_LOCK: Mutex<()> = Mutex::new(());
    let _setup = START_LOCK.lock().unwrap();
    if REQUESTED.load(Ordering::Acquire) != session_id {
        return Ok(());
    }
    let _ = teardown_active(None);
    let power = Arc::new(AtomicU32::new(0));
    let tap_power = power.clone();

    let locale_id = locale
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "zh-CN".to_string());

    let latest_text = Arc::new(Mutex::new(String::new()));
    let latest_for_cb = latest_text.clone();
    let events_for_cb = events.clone();

    let active = unsafe {
        let session = AVAudioSession::sharedInstance();
        let category = AVAudioSessionCategoryRecord
            .ok_or_else(|| anyhow!("当前设备不支持录音会话"))?;
        let mode = AVAudioSessionModeMeasurement
            .ok_or_else(|| anyhow!("当前设备不支持语音识别模式"))?;
        session
            .setCategory_mode_options_error(
                category,
                mode,
                AVAudioSessionCategoryOptions::DuckOthers,
            )
            .map_err(|e| anyhow!("无法配置录音会话：{}", e.localizedDescription()))?;
        session
            .setActive_withOptions_error(
                true,
                AVAudioSessionSetActiveOptions::NotifyOthersOnDeactivation,
            )
            .map_err(|e| anyhow!("无法启动录音会话：{}", e.localizedDescription()))?;

        let ns_locale = NSLocale::initWithLocaleIdentifier(
            NSLocale::alloc(),
            &NSString::from_str(&locale_id),
        );
        let recognizer = SFSpeechRecognizer::initWithLocale(SFSpeechRecognizer::alloc(), &ns_locale)
            .or_else(|| SFSpeechRecognizer::init(SFSpeechRecognizer::alloc()))
            .ok_or_else(|| anyhow!("当前系统语音识别服务暂不可用"))?;
        if !recognizer.isAvailable() {
            return Err(anyhow!("当前设备的语音识别服务暂不可用，请检查网络或系统听写设置。"));
        }

        let engine = AVAudioEngine::new();
        let input_node = engine.inputNode();
        let format = input_node.outputFormatForBus(0);
        if format.sampleRate() <= 0.0 || format.channelCount() == 0 {
            let _ = session.setActive_withOptions_error(
                false,
                AVAudioSessionSetActiveOptions::NotifyOthersOnDeactivation,
            );
            return Err(anyhow!("未检测到可用的麦克风输入，请检查模拟器或设备的音频输入设置。"));
        }

        let request = SFSpeechAudioBufferRecognitionRequest::new();
        request.setShouldReportPartialResults(true);

        let result_block = RcBlock::new(
            move |result: *mut SFSpeechRecognitionResult, error: *mut NSError| {
                if let Some(res) = result.as_ref() {
                    let transcript = res.bestTranscription().formattedString().to_string();
                    let is_final = res.isFinal();
                    *latest_for_cb.lock().unwrap() = transcript.clone();
                    events_for_cb.push(NativeEvent::SpeechState {
                        session_id,
                        active: !is_final,
                        transcript,
                        is_final,
                        error: None,
                    });
                    if is_final {
                        let _ = teardown_active(Some(session_id));
                    }
                    return;
                }
                if let Some(err) = error.as_ref() {
                    let msg = err.localizedDescription().to_string();
                    let final_text = teardown_active(Some(session_id));
                    events_for_cb.push(NativeEvent::SpeechState {
                        session_id,
                        active: false,
                        transcript: final_text,
                        is_final: true,
                        error: Some(msg),
                    });
                }
            },
        );

        let task = recognizer.recognitionTaskWithRequest_resultHandler(&request, &result_block);

        let req_for_tap = SendRequest(request.clone());
        let tap_block = RcBlock::new(
            move |buffer: NonNull<AVAudioPCMBuffer>, _when: NonNull<AVAudioTime>| {
                meter(buffer.as_ref(), &tap_power);
                req_for_tap.0.appendAudioPCMBuffer(buffer.as_ref());
            },
        );
        input_node.installTapOnBus_bufferSize_format_block(
            0,
            1024,
            Some(&format),
            &*tap_block as *const _ as *mut _,
        );
        engine.prepare();
        if let Err(e) = engine.startAndReturnError() {
            input_node.removeTapOnBus(0);
            request.endAudio();
            task.cancel();
            let _ = session.setActive_withOptions_error(
                false,
                AVAudioSessionSetActiveOptions::NotifyOthersOnDeactivation,
            );
            return Err(anyhow!("无法启动麦克风录音：{}", e.localizedDescription()));
        }

        ActiveSpeech {
            session_id,
            power,
            engine,
            request,
            task,
            latest_text,
        }
    };

    *active_slot().lock().unwrap() = Some(active);
    if REQUESTED.load(Ordering::Acquire) != session_id {
        teardown_active(Some(session_id));
        return Ok(());
    }
    events.push(NativeEvent::SpeechState {
        session_id,
        active: true,
        transcript: String::new(),
        is_final: false,
        error: None,
    });
    Ok(())
}

pub fn stop(events: Arc<EventHub>) -> String {
    let session_id = REQUESTED.swap(0, Ordering::AcqRel);
    let transcript = teardown_active(Some(session_id));
    events.push(NativeEvent::SpeechState {
        session_id,
        active: false,
        transcript: transcript.clone(),
        is_final: true,
        error: None,
    });
    transcript
}
