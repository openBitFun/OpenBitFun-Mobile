//! One-shot device reminders. The notification center owns the schedule across launches.
use anyhow::{Result, anyhow, ensure};
use block2::RcBlock;
use objc2::runtime::{AnyObject, Bool};
use objc2_foundation::{NSArray, NSDictionary, NSError, NSNumber, NSString};
use objc2_user_notifications::{
    UNAuthorizationOptions, UNAuthorizationStatus, UNNotificationSettings,
    UNMutableNotificationContent, UNNotificationRequest,
    UNNotificationSound, UNTimeIntervalNotificationTrigger, UNUserNotificationCenter,
};
use serde::Serialize;
use std::ptr::NonNull;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::sync::oneshot;

const PREFIX: &str = "bifang.reminder.";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    id: String,
    text: String,
    due_at: u64,
}

/// Read only. Opening settings must never start an authorization prompt.
pub async fn permission() -> Result<String> {
    let (tx, rx) = oneshot::channel();
    {
        let tx = Mutex::new(Some(tx));
        let callback = RcBlock::new(move |settings: NonNull<UNNotificationSettings>| {
            // The notification center guarantees the object for this callback's lifetime.
            let status = match unsafe { settings.as_ref() }.authorizationStatus() {
                UNAuthorizationStatus::NotDetermined => "undetermined",
                UNAuthorizationStatus::Denied => "denied",
                UNAuthorizationStatus::Authorized => "authorized",
                UNAuthorizationStatus::Provisional => "provisional",
                UNAuthorizationStatus::Ephemeral => "ephemeral",
                _ => "unknown",
            };
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(status.to_string());
            }
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .getNotificationSettingsWithCompletionHandler(&callback);
    }
    Ok(rx.await?)
}

async fn authorize() -> Result<()> {
    let (tx, rx) = oneshot::channel();
    {
        let tx = Mutex::new(Some(tx));
        let callback = RcBlock::new(move |granted: Bool, error: *mut NSError| {
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(error.is_null() && granted.as_bool());
            }
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .requestAuthorizationWithOptions_completionHandler(
                UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound,
                &callback,
            );
    }
    ensure!(
        rx.await?,
        "未获得系统通知权限。请在 iOS 设置中允许毕方发送通知后重试。"
    );
    Ok(())
}

pub async fn schedule(call_id: &str, text: &str, seconds: u32) -> Result<Reminder> {
    let text = text.trim();
    ensure!(
        !text.is_empty() && text.chars().count() <= 240,
        "提醒内容需要在 1 到 240 字以内"
    );
    ensure!(seconds > 0, "提醒时间必须在将来");
    authorize().await?;
    let id = format!("{PREFIX}{call_id}");
    let due_at = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as u64
        + u64::from(seconds) * 1000;
    let (tx, rx) = oneshot::channel();
    {
        let content = UNMutableNotificationContent::new();
        content.setTitle(&NSString::from_str("毕方提醒"));
        content.setBody(&NSString::from_str(text));
        content.setSound(Some(&UNNotificationSound::defaultSound()));
        let key = NSString::from_str("dueAt");
        let value = NSNumber::new_u64(due_at);
        let metadata = NSDictionary::<_, AnyObject>::from_slices(&[&*key], &[&*value]);
        // Immutable property-list dictionary with NSString keys and NSNumber values.
        unsafe {
            content.setUserInfo(&objc2::rc::Retained::cast_unchecked(metadata));
        }
        let trigger = UNTimeIntervalNotificationTrigger::triggerWithTimeInterval_repeats(
            f64::from(seconds),
            false,
        );
        let request = UNNotificationRequest::requestWithIdentifier_content_trigger(
            &NSString::from_str(&id),
            &content,
            Some(&trigger),
        );
        let tx = Mutex::new(Some(tx));
        let callback = RcBlock::new(move |error: *mut NSError| {
            // The notification center owns the optional NSError for this callback.
            let message =
                unsafe { error.as_ref() }.map(|err| err.localizedDescription().to_string());
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(message);
            }
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .addNotificationRequest_withCompletionHandler(&request, Some(&callback));
    }
    if let Some(error) = rx.await? {
        return Err(anyhow!("系统未能保存提醒：{error}"));
    }
    Ok(Reminder {
        id,
        text: text.into(),
        due_at,
    })
}

pub async fn pending() -> Result<Vec<Reminder>> {
    let (tx, rx) = oneshot::channel();
    {
        let tx = Mutex::new(Some(tx));
        let callback = RcBlock::new(move |requests: NonNull<NSArray<UNNotificationRequest>>| {
            let mut items = Vec::new();
            // iOS supplies a non-null NSArray valid for the duration of the callback.
            for request in unsafe { requests.as_ref() }.iter() {
                let id = request.identifier().to_string();
                if !id.starts_with(PREFIX) {
                    continue;
                }
                let content = request.content();
                if let Some(value) = content
                    .userInfo()
                    .objectForKey(&NSString::from_str("dueAt"))
                {
                    if let Some(number) = value.downcast_ref::<NSNumber>() {
                        items.push(Reminder {
                            id,
                            text: content.body().to_string(),
                            due_at: number.as_u64(),
                        });
                    }
                }
            }
            items.sort_by_key(|item| item.due_at);
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send(items);
            }
        });
        UNUserNotificationCenter::currentNotificationCenter()
            .getPendingNotificationRequestsWithCompletionHandler(&callback);
    }
    Ok(rx.await?)
}

pub fn cancel(id: &str) -> Result<()> {
    ensure!(id.starts_with(PREFIX), "无效的提醒");
    let identifiers = NSArray::from_retained_slice(&[NSString::from_str(id)]);
    UNUserNotificationCenter::currentNotificationCenter()
        .removePendingNotificationRequestsWithIdentifiers(&identifiers);
    Ok(())
}
