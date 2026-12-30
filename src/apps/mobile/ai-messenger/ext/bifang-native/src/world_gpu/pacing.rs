//! Keep gestures on the display clock. Between gestures, request just one
//! future frame so NSH can sleep without submitting empty Metal passes.
use nsh_gpu::GpuWaker;
use std::time::{Duration, Instant};
use tokio::task::JoinHandle;

#[derive(Clone, Copy, Default, PartialEq, Eq)]
struct PowerBudget {
    low_power: bool,
    hot: bool,
    critical: bool,
}

impl PowerBudget {
    #[cfg(target_os = "ios")]
    fn read() -> Self {
        use objc2_foundation::{NSProcessInfo, NSProcessInfoThermalState as Thermal};
        let system = NSProcessInfo::processInfo();
        let state = system.thermalState();
        Self {
            low_power: system.isLowPowerModeEnabled(),
            hot: state >= Thermal::Serious,
            critical: state >= Thermal::Critical,
        }
    }

    #[cfg(not(target_os = "ios"))]
    fn read() -> Self {
        Self::default()
    }

    // None lets the host synchronize directly to display refresh.
    fn fps(self, interacting: bool) -> Option<u32> {
        match (self.critical, self.hot || self.low_power, interacting) {
            (true, _, true) => Some(24),
            (true, _, false) => Some(15),
            (_, true, true) => Some(30),
            (_, true, false) => Some(20),
            (_, _, true) => None,
            (_, _, false) => Some(30),
        }
    }
}

#[derive(Default)]
pub(super) struct FramePacer {
    waker: Option<GpuWaker>,
    timer: Option<JoinHandle<()>>,
    budget: PowerBudget,
    next_check: Option<Instant>,
    active_until: Option<Instant>,
    next_frame: Option<(Instant, u32)>,
}

impl FramePacer {
    pub fn prepare(&mut self, waker: GpuWaker) {
        self.cancel();
        self.waker = Some(waker);
    }

    pub fn cancel(&mut self) {
        if let Some(timer) = self.timer.take() {
            timer.abort();
        }
        self.next_frame = None;
        self.active_until = None;
        self.next_check = None;
    }

    pub fn continuous(&self) -> bool {
        self.next_frame.is_none()
    }

    pub fn schedule(&mut self, start: Instant, interacting: bool) {
        // A prop update (e.g. a tap) can render before the pending wake.
        if let Some(timer) = self.timer.take() {
            timer.abort();
        }
        if self.next_check.is_none_or(|t| start >= t) {
            self.budget = PowerBudget::read();
            self.next_check = Some(start + Duration::from_secs(2));
        }
        if interacting {
            self.active_until = Some(start + Duration::from_millis(350));
        }
        let active = self.active_until.is_some_and(|t| start < t);
        let Some(fps) = self.budget.fps(active) else {
            self.next_frame = None;
            return;
        };
        let Some(waker) = self.waker.clone() else {
            return;
        };
        let next = next_deadline(self.next_frame, start, fps);
        self.next_frame = Some((next, fps));
        // Wake just before the next display opportunity. Never sleep on
        // the renderer thread or enqueue another frame from this timer.
        let wake_at = next - Duration::from_millis(4);
        self.timer = Some(crate::bridge::tokio_rt().spawn(async move {
            tokio::time::sleep_until(wake_at.into()).await;
            waker.wake();
        }));
    }
}

impl Drop for FramePacer {
    fn drop(&mut self) {
        self.cancel();
    }
}

// Anchor to the preceding deadline so small delays don't accumulate.
// Restart after a stall or an early input frame instead of catching up.
fn next_deadline(prev: Option<(Instant, u32)>, start: Instant, fps: u32) -> Instant {
    let step = Duration::from_secs(1) / fps;
    let anchor = prev
        .filter(|&(at, last_fps)| {
            last_fps == fps && start.max(at).duration_since(start.min(at)) < step / 2
        })
        .map_or(start, |(at, _)| at);
    anchor + step
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conserve_power_without_slowing_the_normal_phone_transition() {
        let normal = PowerBudget::default();
        assert_eq!(normal.fps(true), None);
        assert_eq!(normal.fps(false), Some(30));
        for budget in [
            PowerBudget {
                low_power: true,
                ..normal
            },
            PowerBudget {
                hot: true,
                ..normal
            },
        ] {
            assert_eq!(budget.fps(true), Some(30));
            assert_eq!(budget.fps(false), Some(20));
        }
        let critical = PowerBudget {
            hot: true,
            critical: true,
            ..normal
        };
        assert_eq!(critical.fps(true), Some(24));
        assert_eq!(critical.fps(false), Some(15));
    }

    #[test]
    fn a_gesture_interrupts_idle_and_pause_cancels_the_next_wake() {
        let (tx, rx) = std::sync::mpsc::channel();
        let mut pacer = FramePacer::default();
        pacer.prepare(GpuWaker::new(move || {
            let _ = tx.send(());
        }));
        let start = Instant::now();
        pacer.next_check = Some(start + Duration::from_secs(10));
        pacer.schedule(start, false);
        assert!(!pacer.continuous());
        rx.recv_timeout(Duration::from_secs(2))
            .expect("one idle wake");
        let touch = Instant::now();
        pacer.schedule(touch, true);
        assert!(pacer.continuous());
        pacer.schedule(touch + Duration::from_millis(50), false);
        assert!(pacer.continuous());
        pacer.schedule(touch + Duration::from_secs(1), false);
        assert!(!pacer.continuous());
        pacer.cancel();
        assert!(pacer.timer.is_none() && pacer.active_until.is_none());
        assert!(rx.try_recv().is_err());
    }

    #[test]
    fn late_frames_do_not_drift_or_burst_after_resume() {
        let start = Instant::now();
        let mut now = start;
        let mut prev = None;
        for i in 0..300 {
            let target = next_deadline(prev, now, 30);
            assert!(target > now);
            prev = Some((target, 30));
            now = target + Duration::from_millis(i % 13);
        }
        assert!(
            now.duration_since(start).abs_diff(Duration::from_secs(10)) < Duration::from_millis(13)
        );
        let resume = now + Duration::from_secs(1);
        assert_eq!(
            next_deadline(prev, resume, 20) - resume,
            Duration::from_millis(50)
        );
        assert_eq!(
            next_deadline(prev, resume, 30) - resume,
            Duration::from_secs(1) / 30
        );
    }
}
