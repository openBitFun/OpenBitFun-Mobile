//! Native iOS EventKit calendar bridge for Bifang.
//!
//! Boundary guarantees:
//! - `permission()` and `upcoming_if_authorized()` NEVER trigger a system permission prompt.
//! - `list_events()` requests access only when the user asks Bifang to check their calendar.
//! - `create_event()` is gated behind Bifang's one-time user approval checkpoint in `runtime.rs`.

use anyhow::{anyhow, ensure, Result};
use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_event_kit::{EKAuthorizationStatus, EKEntityType, EKEvent, EKEventStore, EKSpan};
use objc2_foundation::{NSDate, NSError, NSString};
use serde::Serialize;
use std::sync::Mutex;
use tokio::sync::oneshot;

const MAX_RANGE_MS: i64 = 31 * 24 * 60 * 60 * 1000;
const MAX_EVENTS: usize = 60;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    pub start_at: i64,
    pub end_at: i64,
    pub all_day: bool,
    pub location: Option<String>,
    pub calendar_title: Option<String>,
}

/// Read-only authorization check. Never shows an OS prompt.
pub fn permission() -> String {
    let status = unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) };
    if status == EKAuthorizationStatus::NotDetermined {
        "undetermined".to_string()
    } else if status == EKAuthorizationStatus::Denied {
        "denied".to_string()
    } else if status == EKAuthorizationStatus::Restricted {
        "restricted".to_string()
    } else if status == EKAuthorizationStatus::FullAccess {
        "authorized".to_string()
    } else if status == EKAuthorizationStatus::WriteOnly {
        "writeOnly".to_string()
    } else {
        "unknown".to_string()
    }
}

async fn ensure_full_access() -> Result<()> {
    let current = unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Event) };
    if current == EKAuthorizationStatus::FullAccess {
        return Ok(());
    }
    if current == EKAuthorizationStatus::Denied || current == EKAuthorizationStatus::Restricted {
        return Err(anyhow!(
            "未获得系统日历访问权限。请在 iOS 设置中允许毕方访问日历后重试。"
        ));
    }

    let (tx, rx) = oneshot::channel();
    {
        let store = unsafe { EKEventStore::new() };
        let tx = Mutex::new(Some(tx));
        let callback = RcBlock::new(move |granted: Bool, error: *mut NSError| {
            let err_msg = unsafe { error.as_ref() }.map(|e| e.localizedDescription().to_string());
            if let Some(tx) = tx.lock().unwrap().take() {
                let _ = tx.send((granted.as_bool(), err_msg));
            }
        });
        unsafe {
            store.requestFullAccessToEventsWithCompletion(
                &*(&callback as &RcBlock<dyn Fn(Bool, *mut NSError)>) as *const _ as *mut _,
            );
        }
    }
    let (granted, err_msg) = rx.await?;
    if !granted {
        if let Some(err) = err_msg {
            return Err(anyhow!("未获得日历权限：{err}"));
        }
        return Err(anyhow!("未获得系统日历访问权限。请在 iOS 设置中允许访问后重试。"));
    }
    Ok(())
}

fn read_events_with_store(
    store: &EKEventStore,
    start_ms: i64,
    end_ms: i64,
) -> Result<Vec<CalendarEvent>> {
    ensure!(end_ms > start_ms, "结束时间必须晚于开始时间");
    ensure!(
        end_ms - start_ms <= MAX_RANGE_MS,
        "单次最多查询 31 天内的日程"
    );
    let start_date = NSDate::dateWithTimeIntervalSince1970(start_ms as f64 / 1000.0);
    let end_date = NSDate::dateWithTimeIntervalSince1970(end_ms as f64 / 1000.0);
    let predicate = unsafe {
        store.predicateForEventsWithStartDate_endDate_calendars(&start_date, &end_date, None)
    };
    let raw = unsafe { store.eventsMatchingPredicate(&predicate) };
    let mut items = Vec::new();
    for event in raw.iter() {
        let title = unsafe { event.title() }.to_string();
        let start = unsafe { event.startDate() };
        let end = unsafe { event.endDate() };
        let start_at = (start.timeIntervalSince1970() * 1000.0) as i64;
        let end_at = (end.timeIntervalSince1970() * 1000.0) as i64;
        let all_day = unsafe { event.isAllDay() };
        let location = unsafe { event.location() }
            .map(|s| s.to_string().trim().to_string())
            .filter(|s| !s.is_empty());
        let calendar_title = unsafe { event.calendar() }
            .map(|cal| unsafe { cal.title() }.to_string())
            .filter(|s| !s.is_empty());
        let id = unsafe { event.eventIdentifier() }
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("ev-{start_at}-{}", items.len()));
        items.push(CalendarEvent {
            id,
            title,
            start_at,
            end_at,
            all_day,
            location,
            calendar_title,
        });
    }
    items.sort_by_key(|ev| ev.start_at);
    items.truncate(MAX_EVENTS);
    Ok(items)
}

/// Passive read for `此刻` tab: returns events ONLY if the user has already granted full access.
/// Never triggers an OS prompt.
pub fn upcoming_if_authorized(start_ms: i64, end_ms: i64) -> Result<Vec<CalendarEvent>> {
    if permission() != "authorized" {
        return Ok(Vec::new());
    }
    let store = unsafe { EKEventStore::new() };
    read_events_with_store(&store, start_ms, end_ms)
}

pub async fn list_events(start_ms: i64, end_ms: i64) -> Result<Vec<CalendarEvent>> {
    ensure_full_access().await?;
    let store = unsafe { EKEventStore::new() };
    read_events_with_store(&store, start_ms, end_ms)
}

pub async fn create_event(
    title: &str,
    start_ms: i64,
    end_ms: i64,
    location: Option<&str>,
    notes: Option<&str>,
) -> Result<CalendarEvent> {
    let title = title.trim();
    ensure!(
        !title.is_empty() && title.chars().count() <= 160,
        "日程标题需要在 1 到 160 字以内"
    );
    ensure!(end_ms > start_ms, "日程结束时间必须晚于开始时间");
    ensure_full_access().await?;
    let store = unsafe { EKEventStore::new() };
    let event = unsafe { EKEvent::eventWithEventStore(&store) };
    let default_cal = unsafe { store.defaultCalendarForNewEvents() }
        .ok_or_else(|| anyhow!("系统日历中没有可写入的默认日历"))?;
    let start_date = NSDate::dateWithTimeIntervalSince1970(start_ms as f64 / 1000.0);
    let end_date = NSDate::dateWithTimeIntervalSince1970(end_ms as f64 / 1000.0);
    unsafe {
        event.setCalendar(Some(&default_cal));
        event.setTitle(Some(&NSString::from_str(title)));
        event.setStartDate(Some(&start_date));
        event.setEndDate(Some(&end_date));
        if let Some(loc) = location.map(str::trim).filter(|s| !s.is_empty()) {
            event.setLocation(Some(&NSString::from_str(loc)));
        }
        if let Some(note) = notes.map(str::trim).filter(|s| !s.is_empty()) {
            event.setNotes(Some(&NSString::from_str(note)));
        }
        store
            .saveEvent_span_commit_error(&event, EKSpan::ThisEvent, true)
            .map_err(|err| anyhow!("未能写入系统日历：{}", err.localizedDescription()))?;
    }
    let calendar_title = Some(unsafe { default_cal.title() }.to_string()).filter(|s| !s.is_empty());
    let id = unsafe { event.eventIdentifier() }
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("ev-created-{start_ms}"));
    Ok(CalendarEvent {
        id,
        title: title.to_string(),
        start_at: start_ms,
        end_at: end_ms,
        all_day: false,
        location: location.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
        calendar_title,
    })
}

pub async fn update_event(
    event_id: &str,
    title: Option<&str>,
    start_ms: Option<i64>,
    end_ms: Option<i64>,
    location: Option<&str>,
    notes: Option<&str>,
) -> Result<CalendarEvent> {
    let event_id = event_id.trim();
    ensure!(!event_id.is_empty(), "缺少系统日历日程 ID");
    ensure_full_access().await?;
    let store = unsafe { EKEventStore::new() };
    let event = unsafe { store.eventWithIdentifier(&NSString::from_str(event_id)) }
        .ok_or_else(|| anyhow!("在系统日历中找不到对应的日程"))?;

    let current_start = (unsafe { event.startDate() }.timeIntervalSince1970() * 1000.0) as i64;
    let current_end = (unsafe { event.endDate() }.timeIntervalSince1970() * 1000.0) as i64;
    let next_start = start_ms.unwrap_or(current_start);
    let next_end = end_ms.unwrap_or(current_end);
    ensure!(next_end > next_start, "日程结束时间必须晚于开始时间");

    if let Some(raw_title) = title {
        let trimmed = raw_title.trim();
        ensure!(
            !trimmed.is_empty() && trimmed.chars().count() <= 160,
            "日程标题需要在 1 到 160 字以内"
        );
        unsafe { event.setTitle(Some(&NSString::from_str(trimmed))) };
    }
    if start_ms.is_some() {
        let start_date = NSDate::dateWithTimeIntervalSince1970(next_start as f64 / 1000.0);
        unsafe { event.setStartDate(Some(&start_date)) };
    }
    if end_ms.is_some() {
        let end_date = NSDate::dateWithTimeIntervalSince1970(next_end as f64 / 1000.0);
        unsafe { event.setEndDate(Some(&end_date)) };
    }
    if let Some(loc) = location {
        let trimmed = loc.trim();
        let value = (!trimmed.is_empty()).then(|| NSString::from_str(trimmed));
        unsafe { event.setLocation(value.as_deref()) };
    }
    if let Some(note) = notes {
        let trimmed = note.trim();
        let value = (!trimmed.is_empty()).then(|| NSString::from_str(trimmed));
        unsafe { event.setNotes(value.as_deref()) };
    }

    unsafe {
        store
            .saveEvent_span_commit_error(&event, EKSpan::ThisEvent, true)
            .map_err(|err| anyhow!("未能更新系统日历：{}", err.localizedDescription()))?;
    }

    let final_title = unsafe { event.title() }.to_string();
    let final_location = unsafe { event.location() }
        .map(|s| s.to_string().trim().to_string())
        .filter(|s| !s.is_empty());
    let calendar_title = unsafe { event.calendar() }
        .map(|cal| unsafe { cal.title() }.to_string())
        .filter(|s| !s.is_empty());
    let final_id = unsafe { event.eventIdentifier() }
        .map(|s| s.to_string())
        .unwrap_or_else(|| event_id.to_string());

    Ok(CalendarEvent {
        id: final_id,
        title: final_title,
        start_at: next_start,
        end_at: next_end,
        all_day: unsafe { event.isAllDay() },
        location: final_location,
        calendar_title,
    })
}

pub async fn delete_event(event_id: &str) -> Result<bool> {
    let event_id = event_id.trim();
    ensure!(!event_id.is_empty(), "缺少系统日历日程 ID");
    ensure_full_access().await?;
    let store = unsafe { EKEventStore::new() };
    let event = unsafe { store.eventWithIdentifier(&NSString::from_str(event_id)) }
        .ok_or_else(|| anyhow!("在系统日历中找不到对应的日程"))?;
    unsafe {
        store
            .removeEvent_span_commit_error(&event, EKSpan::ThisEvent, true)
            .map_err(|err| anyhow!("未能删除系统日历日程：{}", err.localizedDescription()))?;
    }
    Ok(true)
}
