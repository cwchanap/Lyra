use super::helpers::{application_fixture, registered_write};
use crate::game::save::application::{
    ApplicationPersistence, AutosaveWriteReceipt, BackgroundRetryTrigger, FlushOperation,
    PendingAutosave, PersistenceHealthView, ThumbnailActivityView, ThumbnailCapturePurpose,
    AUTOSAVE_DEBOUNCE, THUMBNAIL_CAPTURE_TIMEOUT,
};
#[cfg(feature = "e2e")]
use crate::game::save::e2e_faults::E2ePersistenceFaultBoundary;
use crate::game::save::schema::SaveSlotRef;
use crate::game::GameError;
use std::sync::{Arc, Mutex};
use std::time::Duration;

async fn settle_autosave() {
    tokio::time::advance(AUTOSAVE_DEBOUNCE).await;
    for _ in 0..8 {
        tokio::task::yield_now().await;
    }
}

fn set_revision(persistence: &ApplicationPersistence, revision: u64) {
    persistence
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = revision;
}

#[tokio::test(start_paused = true)]
async fn revisions_one_two_three_within_trailing_window_write_only_three() {
    let fixture = application_fixture_at_revision(1);
    for revision in 1..=3 {
        set_revision(&fixture.persistence, revision);
        fixture
            .persistence
            .notify_durable_commit_without_thumbnail(1, revision);
        tokio::time::advance(Duration::from_millis(200)).await;
    }
    settle_autosave().await;

    assert_eq!(
        fixture
            .persistence
            .last_successful_write()
            .unwrap()
            .durable_revision,
        3
    );
}

#[tokio::test(start_paused = true)]
async fn no_thumbnail_analysis_burst_writes_latest_revision_without_thumbnail_activity() {
    let fixture = application_fixture_at_revision(3);
    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 3)
        .is_none());
    assert_eq!(
        fixture.persistence.thumbnail_activity(),
        ThumbnailActivityView::Idle
    );
    settle_autosave().await;

    assert_eq!(
        fixture
            .persistence
            .last_successful_write()
            .unwrap()
            .durable_revision,
        3
    );
    assert_eq!(
        fixture.persistence.thumbnail_activity(),
        ThumbnailActivityView::Idle
    );
}

#[tokio::test(start_paused = true)]
async fn no_thumbnail_retry_and_supersession_never_issue_capture_request() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .record_background_failure(1, 1, false, GameError::save_write_failed());
    assert!(fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave)
        .is_none());
    assert_eq!(
        fixture.persistence.thumbnail_activity(),
        ThumbnailActivityView::Idle
    );
}

#[tokio::test(start_paused = true)]
async fn no_thumbnail_background_failure_retries_without_capture_or_warning_activity() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .record_background_failure(1, 1, false, GameError::save_write_failed());
    fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::Flush);
    assert_eq!(
        fixture.persistence.thumbnail_activity(),
        ThumbnailActivityView::Idle
    );
}

#[tokio::test(start_paused = true)]
async fn in_flight_no_thumbnail_failure_keeps_origin_policy_for_retry_after_supersession() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .record_background_failure(1, 1, false, GameError::save_write_failed());
    set_revision(&fixture.persistence, 2);
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 2);
    assert!(fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave)
        .is_none());
}

#[tokio::test(start_paused = true)]
async fn stale_no_thumbnail_retry_cannot_replace_a_newer_pending_write() {
    let fixture = application_fixture_at_revision(2);
    fixture
        .persistence
        .record_background_failure(1, 1, false, GameError::save_write_failed());
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 2);
    let pending = fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .pending_autosave
        .clone();
    fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave);

    assert_eq!(
        fixture
            .persistence
            .state
            .lock()
            .unwrap()
            .pending_autosave
            .as_ref()
            .map(|value| value.ticket.clone()),
        pending.map(|value| value.ticket)
    );
}

#[tokio::test(start_paused = true)]
async fn no_thumbnail_retry_does_not_supersede_newer_pending_write_after_eligibility() {
    let fixture = application_fixture_at_revision(2);
    fixture
        .persistence
        .record_background_failure(1, 1, false, GameError::save_write_failed());
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 2);
    let ticket = fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .pending_autosave
        .as_ref()
        .unwrap()
        .ticket
        .clone();
    fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave);
    assert_eq!(
        fixture
            .persistence
            .state
            .lock()
            .unwrap()
            .pending_autosave
            .as_ref()
            .unwrap()
            .ticket,
        ticket
    );
}

#[tokio::test(start_paused = true)]
async fn ordinary_retry_does_not_supersede_newer_pending_write_after_eligibility() {
    let fixture = application_fixture_at_revision(2);
    fixture
        .persistence
        .record_background_failure(1, 1, true, GameError::save_write_failed());
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 2);
    assert!(fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave)
        .is_none());
}

#[tokio::test]
async fn no_thumbnail_autosave_does_not_hide_unrelated_live_activity() {
    let persistence = ApplicationPersistence::ticket_only();
    let activities = Arc::new(Mutex::new(Vec::new()));
    let activity_log = Arc::clone(&activities);
    persistence.subscribe(
        |_| {},
        move |activity| activity_log.lock().unwrap().push(activity),
    );
    let manual = persistence
        .prepare_thumbnail(ThumbnailCapturePurpose::ManualSave {
            session_generation: 1,
            durable_revision: 1,
        })
        .unwrap();

    assert!(persistence
        .notify_durable_commit_without_thumbnail(1, 2)
        .is_none());
    assert_eq!(
        persistence.thumbnail_activity(),
        ThumbnailActivityView::Capturing
    );
    assert!(persistence
        .state
        .lock()
        .unwrap()
        .tickets
        .contains_key(&manual.ticket));
    assert_eq!(
        activities.lock().unwrap().as_slice(),
        &[
            ThumbnailActivityView::Idle,
            ThumbnailActivityView::Capturing
        ]
    );
}

#[tokio::test]
async fn autosave_supersession_recomputes_activity_without_hiding_unrelated_capture() {
    let persistence = ApplicationPersistence::ticket_only();
    let activities = Arc::new(Mutex::new(Vec::new()));
    let activity_log = Arc::clone(&activities);
    persistence.subscribe(
        |_| {},
        move |activity| activity_log.lock().unwrap().push(activity),
    );

    let ordinary = persistence.notify_durable_commit(1, 1).unwrap();
    assert_eq!(
        persistence.thumbnail_activity(),
        ThumbnailActivityView::Capturing
    );
    assert!(persistence
        .notify_durable_commit_without_thumbnail(1, 2)
        .is_none());
    assert_eq!(
        persistence.thumbnail_activity(),
        ThumbnailActivityView::Idle
    );
    assert!(!persistence
        .state
        .lock()
        .unwrap()
        .tickets
        .contains_key(&ordinary.ticket));
    assert_eq!(
        activities.lock().unwrap().as_slice(),
        &[
            ThumbnailActivityView::Idle,
            ThumbnailActivityView::Capturing,
            ThumbnailActivityView::Idle,
        ]
    );

    let manual = persistence
        .prepare_thumbnail(ThumbnailCapturePurpose::ManualSave {
            session_generation: 1,
            durable_revision: 2,
        })
        .unwrap();
    assert_eq!(
        persistence.thumbnail_activity(),
        ThumbnailActivityView::Capturing
    );
    let newer_ordinary = persistence.notify_durable_commit(1, 3).unwrap();
    assert_eq!(
        persistence.thumbnail_activity(),
        ThumbnailActivityView::Capturing
    );
    assert!(persistence
        .notify_durable_commit_without_thumbnail(1, 4)
        .is_none());
    assert_eq!(
        persistence.thumbnail_activity(),
        ThumbnailActivityView::Capturing
    );
    let state = persistence.state.lock().unwrap();
    assert!(state.tickets.contains_key(&manual.ticket));
    assert!(!state.tickets.contains_key(&newer_ordinary.ticket));
    drop(state);
    assert!(activities
        .lock()
        .unwrap()
        .iter()
        .skip(3)
        .all(|activity| *activity == ThumbnailActivityView::Capturing));
}

#[tokio::test(start_paused = true)]
async fn debounce_and_thumbnail_wait_do_not_hold_operation_gate() {
    let fixture = application_fixture();
    fixture.persistence.notify_durable_commit(1, 1).unwrap();

    tokio::task::yield_now().await;
    assert!(fixture.persistence.operation_gate.try_lock().is_ok());

    tokio::time::advance(AUTOSAVE_DEBOUNCE).await;
    tokio::task::yield_now().await;
    assert!(fixture.persistence.operation_gate.try_lock().is_ok());
}

#[tokio::test(start_paused = true)]
async fn debounce_spends_the_existing_ticket_deadline() {
    let fixture = application_fixture_at_revision(1);
    let request = fixture.persistence.notify_durable_commit(1, 1).unwrap();
    let _issued = fixture
        .persistence
        .ticket_issued_at(&request.ticket)
        .unwrap();
    tokio::time::advance(AUTOSAVE_DEBOUNCE).await;
    assert!(
        fixture
            .persistence
            .ticket_deadline(&request.ticket)
            .unwrap()
            .duration_since(tokio::time::Instant::now())
            < THUMBNAIL_CAPTURE_TIMEOUT
    );
    fixture
        .persistence
        .report_thumbnail_failure(&request.ticket)
        .unwrap();
}

#[tokio::test(start_paused = true)]
async fn capture_timeout_writes_unavailable_without_degrading_persistence() {
    let fixture = application_fixture_at_revision(1);
    fixture.persistence.notify_durable_commit(1, 1).unwrap();
    tokio::time::advance(AUTOSAVE_DEBOUNCE + THUMBNAIL_CAPTURE_TIMEOUT).await;
    for _ in 0..8 {
        tokio::task::yield_now().await;
    }

    assert_eq!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
    assert!(fixture.persistence.last_successful_write().is_some());
}

#[tokio::test(start_paused = true)]
async fn revision_during_write_schedules_one_follow_up_for_newest_revision() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 1);
    set_revision(&fixture.persistence, 2);
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 2);
    settle_autosave().await;

    assert_eq!(
        fixture
            .persistence
            .last_successful_write()
            .unwrap()
            .durable_revision,
        2
    );
}

#[tokio::test(start_paused = true)]
async fn first_write_success_keeps_health_pending_while_follow_up_is_outstanding() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 1);
    set_revision(&fixture.persistence, 2);
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 2);
    assert_eq!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Pending
    );
}

#[tokio::test(start_paused = true)]
async fn prior_generation_high_revision_never_suppresses_new_generation_low_revision() {
    let fixture = application_fixture_at_revision(1);
    fixture.persistence.next_session_generation().unwrap();
    {
        let mut session = fixture.persistence.session.lock().unwrap();
        session.persistence.generation = 2;
    }
    set_revision(&fixture.persistence, 1);
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(2, 1);
    settle_autosave().await;
    assert_eq!(
        fixture
            .persistence
            .last_successful_write()
            .unwrap()
            .session_generation,
        2
    );
}

#[tokio::test(start_paused = true)]
async fn same_scene_recovery_points_reuse_the_slot_and_record_generation_scoped_success() {
    let fixture = application_fixture_at_revision(0);
    for revision in [8, 9] {
        set_revision(&fixture.persistence, revision);
        fixture
            .persistence
            .notify_durable_commit_without_thumbnail(1, revision);
        settle_autosave().await;
        assert_eq!(
            fixture
                .persistence
                .last_successful_write()
                .unwrap()
                .durable_revision,
            revision
        );
    }

    let written = fixture.persistence.last_successful_write().unwrap();
    assert_eq!(written.session_generation, 1);
    assert_eq!(written.durable_revision, 9);
    assert_eq!(written.slot, SaveSlotRef::Auto { slot: 1 });
    assert_eq!(
        fixture.persistence.autosave_target(1),
        Some(SaveSlotRef::Auto { slot: 1 })
    );
}

#[tokio::test(start_paused = true)]
async fn prior_generation_target_is_not_visible_to_new_generation_before_first_success() {
    let fixture = application_fixture_at_revision(0);
    set_revision(&fixture.persistence, 1);
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 1);
    settle_autosave().await;

    assert_eq!(
        fixture.persistence.autosave_target(1),
        Some(SaveSlotRef::Auto { slot: 1 })
    );
    assert!(fixture.persistence.autosave_target(2).is_none());
}

#[tokio::test(start_paused = true)]
async fn later_durable_revision_retries_after_background_failure() {
    let fixture = application_fixture_at_revision(0);
    set_revision(&fixture.persistence, 6);
    fixture.filesystem.fail_next_stage();
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 6);
    settle_autosave().await;
    assert!(matches!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));

    set_revision(&fixture.persistence, 7);
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 7);
    settle_autosave().await;
    assert_eq!(
        fixture
            .persistence
            .last_successful_write()
            .unwrap()
            .durable_revision,
        7
    );
}

#[tokio::test(start_paused = true)]
async fn storage_faults_before_temporary_gate_and_replacement_degrade_without_adoption() {
    let fixture = application_fixture_at_revision(0);
    set_revision(&fixture.persistence, 1);
    fixture.filesystem.fail_next_stage();
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 1);
    settle_autosave().await;

    assert!(matches!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
    assert!(fixture.persistence.last_successful_write().is_none());
    assert!(fixture.persistence.autosave_target(1).is_none());
}

#[tokio::test(start_paused = true)]
async fn stale_session_generation_fence_rejects_autosave_without_reinstalling_pending_or_overwriting_health(
) {
    let fixture = application_fixture_at_revision(1);
    {
        let mut state = fixture.persistence.state.lock().unwrap();
        state.next_session_generation = 2;
        state.pending_autosave = None;
        state.persistence_health = PersistenceHealthView::Healthy;
    }

    assert!(fixture.persistence.notify_durable_commit(1, 11).is_none());
    let state = fixture.persistence.state.lock().unwrap();
    assert!(state.pending_autosave.is_none());
    assert!(state.tickets.is_empty());
    drop(state);
    assert_eq!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );

    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(2, 20);
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .pending_autosave
        .is_some());
}

#[tokio::test(start_paused = true)]
async fn failed_revision_does_not_timer_loop_and_explicit_actions_retry_once() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .record_background_failure(1, 1, false, GameError::save_write_failed());
    assert!(fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave)
        .is_none());
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .pending_autosave
        .is_some());
}

#[tokio::test(start_paused = true)]
async fn superseded_autosave_discard_leaves_health_pending_not_failed() {
    let fixture = application_fixture_at_revision(1);
    let persistence = fixture.persistence.clone();
    fixture.filesystem.set_stage_hook(move || {
        set_revision(&persistence, 2);
        persistence.notify_durable_commit_without_thumbnail(1, 2);
        persistence.session.lock().unwrap().persistence.generation = 2;
    });
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 1);
    tokio::time::advance(AUTOSAVE_DEBOUNCE).await;
    fixture.filesystem.wait_for_stage().await;

    tokio::time::timeout(Duration::from_secs(1), async {
        loop {
            if fixture.filesystem.discarded_count() == 1 {
                return;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("the stale staged write must be discarded");

    assert_eq!(fixture.filesystem.installed_count(), 0);
    let state = fixture.persistence.state.lock().unwrap();
    assert_eq!(
        state
            .pending_autosave
            .as_ref()
            .map(|pending| pending.durable_revision),
        Some(2)
    );
    assert!(state.failed_write.is_none());
    assert!(state.failure_challenges.is_empty());
    assert_eq!(state.persistence_health, PersistenceHealthView::Pending);
}

#[test]
fn stale_generation_discards_prepared_write_without_installing_it() {
    let fixture = application_fixture_at_revision(1);
    let prepared = registered_write(1, 1)
        .prepare(fixture.persistence.fs.as_ref(), &fixture.persistence.root)
        .unwrap();
    set_revision(&fixture.persistence, 2);
    fixture.session.lock().unwrap().persistence.generation = 2;
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 2);

    let stale = match fixture.persistence.commit_current(prepared).unwrap() {
        crate::game::save::application::AutosaveCommitOutcome::Stale(prepared) => prepared,
        crate::game::save::application::AutosaveCommitOutcome::Committed(_) => {
            panic!("generation drift must make the staged write stale")
        }
    };
    stale.discard().unwrap();

    let state = fixture.persistence.state.lock().unwrap();
    assert!(state.failed_write.is_none());
    assert!(state.failure_challenges.is_empty());
    assert_eq!(state.persistence_health, PersistenceHealthView::Pending);
}

#[tokio::test(start_paused = true)]
async fn stale_notify_durable_commit_is_rejected_before_mutating_coordinator_state() {
    let fixture = application_fixture_at_revision(1);
    fixture.persistence.next_session_generation().unwrap();
    fixture.persistence.next_session_generation().unwrap();
    let before = fixture.persistence.state.lock().unwrap().tickets.len();
    set_revision(&fixture.persistence, 2);
    assert!(fixture.persistence.notify_durable_commit(1, 2).is_none());
    assert_eq!(
        fixture.persistence.state.lock().unwrap().tickets.len(),
        before
    );
}

#[tokio::test(start_paused = true)]
async fn stale_notify_durable_commit_cannot_supersede_live_replacement_autosave_ticket() {
    let fixture = application_fixture_at_revision(1);
    let live = fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 1);
    fixture.persistence.next_session_generation().unwrap();
    fixture.persistence.next_session_generation().unwrap();
    set_revision(&fixture.persistence, 2);
    fixture.persistence.notify_durable_commit(1, 2);
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .pending_autosave
        .is_some());
    assert!(live.is_none());
}

#[cfg(feature = "e2e")]
#[tokio::test]
async fn exit_flush_fault_cancels_pending_autosave_before_failing() {
    let fixture = application_fixture_at_revision(1);
    set_revision(&fixture.persistence, 2);
    fixture
        .session
        .lock()
        .unwrap()
        .persistence
        .exit_flush_requested = true;
    fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 2);
    fixture
        .persistence
        .arm_e2e_persistence_fault(E2ePersistenceFaultBoundary::ExitFlush, 1)
        .unwrap();
    let error = fixture
        .persistence
        .flush_session(FlushOperation::Exit)
        .await
        .unwrap_err();

    assert_eq!(error.code, "saveWriteFailed");
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .pending_autosave
        .is_none());
}

fn application_fixture_at_revision(revision: u64) -> super::helpers::ApplicationFixture {
    super::helpers::application_fixture_at(1, revision)
}

// ---------------------------------------------------------------------------
// record_schedule_failure / record_schedule_failure_without_thumbnail
// ---------------------------------------------------------------------------

#[tokio::test(start_paused = true)]
async fn notify_durable_commit_after_background_failure_records_schedule_failure() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .record_background_failure(1, 1, true, GameError::save_write_failed());
    // issue_thumbnail succeeds, but prepare_autosave fails because
    // failed_write exists at (1,1) and allow_unchanged_retry is false.
    assert!(fixture.persistence.notify_durable_commit(1, 1).is_none());
    assert!(matches!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
    let state = fixture.persistence.state.lock().unwrap();
    assert!(state.tickets.is_empty());
    assert!(state.latest_by_intent.is_empty());
    assert!(state.pending_autosave.is_none());
    drop(state);
    assert!(matches!(
        fixture.persistence.thumbnail_activity(),
        ThumbnailActivityView::Unavailable { .. }
    ));
}

#[tokio::test(start_paused = true)]
async fn notify_durable_commit_without_thumbnail_after_failure_records_schedule_failure() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .record_background_failure(1, 1, false, GameError::save_write_failed());
    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 1)
        .is_none());
    assert!(matches!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
    let state = fixture.persistence.state.lock().unwrap();
    assert!(state.tickets.is_empty());
    assert!(state.pending_autosave.is_none());
}

#[tokio::test(start_paused = true)]
async fn notify_durable_commit_without_thumbnail_stale_generation_skips_schedule_failure() {
    let fixture = application_fixture_at_revision(1);
    fixture.persistence.next_session_generation().unwrap();
    fixture
        .persistence
        .record_background_failure(1, 1, false, GameError::save_write_failed());
    // The failure is for generation 1, but next_session_generation is now 2.
    // issue_terminal_unavailable_thumbnail rejects the stale generation, so
    // record_schedule_failure_without_thumbnail is called with the issue error.
    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail(1, 1)
        .is_none());
}

// ---------------------------------------------------------------------------
// retry_failed_background with thumbnail_capture_required
// ---------------------------------------------------------------------------

#[tokio::test(start_paused = true)]
async fn retry_with_thumbnail_required_reissues_capture_and_reschedules() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .record_background_failure(1, 1, true, GameError::save_write_failed());
    let request = fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave);
    assert!(request.is_some());
    assert_eq!(
        fixture.persistence.thumbnail_activity(),
        ThumbnailActivityView::Capturing
    );
    assert_eq!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Pending
    );
}

#[tokio::test(start_paused = true)]
async fn retry_with_thumbnail_required_retires_when_superseded_by_success() {
    let fixture = application_fixture_at_revision(1);
    fixture
        .persistence
        .record_background_failure(1, 1, true, GameError::save_write_failed());
    {
        let mut state = fixture.persistence.state.lock().unwrap();
        state.last_successful_write = Some(AutosaveWriteReceipt {
            session_generation: 1,
            durable_revision: 1,
            slot: SaveSlotRef::Auto { slot: 1 },
            save_id: "save-a".into(),
        });
    }
    assert!(fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave)
        .is_none());
    assert_eq!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .failed_write
        .is_none());
}

#[tokio::test(start_paused = true)]
async fn retry_with_thumbnail_required_retires_when_superseded_by_pending() {
    let fixture = application_fixture_at_revision(2);
    fixture
        .persistence
        .record_background_failure(1, 1, true, GameError::save_write_failed());
    {
        let mut state = fixture.persistence.state.lock().unwrap();
        state.pending_autosave = Some(PendingAutosave {
            session_generation: 1,
            durable_revision: 2,
            ticket: "pending-ticket".into(),
            purpose: ThumbnailCapturePurpose::Autosave {
                session_generation: 1,
                durable_revision: 2,
            },
            thumbnail_capture_required: true,
            debounce_deadline: tokio::time::Instant::now(),
            capture_deadline: tokio::time::Instant::now() + Duration::from_secs(1),
        });
    }
    assert!(fixture
        .persistence
        .retry_failed_background(BackgroundRetryTrigger::ManualSave)
        .is_none());
    assert_eq!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Pending
    );
}

// ---------------------------------------------------------------------------
// publish_storage_write_health
// ---------------------------------------------------------------------------

#[test]
fn publish_storage_write_health_publishes_degraded_with_cleanup_diagnostic() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence
        .publish_storage_write_health(1, Some(GameError::save_write_failed()))
        .unwrap();
    assert!(matches!(
        persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
}

#[test]
fn publish_storage_write_health_publishes_healthy_without_diagnostic() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence.publish_storage_write_health(1, None).unwrap();
    assert_eq!(
        persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
}

#[test]
fn publish_storage_write_health_rejects_stale_generation() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence.next_session_generation().unwrap();
    assert_eq!(
        persistence
            .publish_storage_write_health(0, None)
            .unwrap_err()
            .code,
        "staleSessionGeneration"
    );
}

// ---------------------------------------------------------------------------
// prepare_autosave error paths
// ---------------------------------------------------------------------------

#[tokio::test(start_paused = true)]
async fn prepare_autosave_rejects_non_autosave_purpose() {
    let persistence = ApplicationPersistence::ticket_only();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
    assert_eq!(
        persistence
            .prepare_autosave(
                ThumbnailCapturePurpose::ManualSave {
                    session_generation: 1,
                    durable_revision: 1,
                },
                "ticket".into(),
                deadline,
                false,
                true,
            )
            .unwrap_err()
            .code,
        "thumbnailTicketPurposeMismatch"
    );
}

#[tokio::test(start_paused = true)]
async fn prepare_autosave_rejects_stale_session_generation() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence.next_session_generation().unwrap();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
    assert_eq!(
        persistence
            .prepare_autosave(
                ThumbnailCapturePurpose::Autosave {
                    session_generation: 0,
                    durable_revision: 1,
                },
                "ticket".into(),
                deadline,
                false,
                true,
            )
            .unwrap_err()
            .code,
        "staleSessionGeneration"
    );
}

#[tokio::test(start_paused = true)]
async fn prepare_autosave_rejects_newer_pending_write() {
    let persistence = ApplicationPersistence::ticket_only();
    {
        let mut state = persistence.state.lock().unwrap();
        state.pending_autosave = Some(PendingAutosave {
            session_generation: 1,
            durable_revision: 5,
            ticket: "existing".into(),
            purpose: ThumbnailCapturePurpose::Autosave {
                session_generation: 1,
                durable_revision: 5,
            },
            thumbnail_capture_required: true,
            debounce_deadline: tokio::time::Instant::now(),
            capture_deadline: tokio::time::Instant::now() + Duration::from_secs(1),
        });
    }
    let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
    assert_eq!(
        persistence
            .prepare_autosave(
                ThumbnailCapturePurpose::Autosave {
                    session_generation: 1,
                    durable_revision: 3,
                },
                "ticket".into(),
                deadline,
                false,
                true,
            )
            .unwrap_err()
            .code,
        "saveWriteFailed"
    );
}

#[tokio::test(start_paused = true)]
async fn prepare_autosave_rejects_unchanged_revision_after_failure() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence
        .state
        .lock()
        .unwrap()
        .failed_write
        .get_or_insert(crate::game::save::application::BackgroundWriteFailure {
            identity: (1, 1),
            diagnostic: GameError::save_write_failed(),
            thumbnail_capture_required: true,
        });
    let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
    assert_eq!(
        persistence
            .prepare_autosave(
                ThumbnailCapturePurpose::Autosave {
                    session_generation: 1,
                    durable_revision: 1,
                },
                "ticket".into(),
                deadline,
                false,
                true,
            )
            .unwrap_err()
            .code,
        "saveWriteFailed"
    );
}

// ---------------------------------------------------------------------------
// resolve_cleanup_failure / record_cleanup_failure
// ---------------------------------------------------------------------------

#[test]
fn resolve_cleanup_failure_clears_degraded_health() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence.record_cleanup_failure(GameError::save_write_failed());
    assert!(matches!(
        persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
    persistence.resolve_cleanup_failure();
    assert_eq!(
        persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
}

#[test]
fn resolve_cleanup_failure_without_existing_failure_is_noop() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence.resolve_cleanup_failure();
    assert_eq!(
        persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
}

#[test]
fn record_cleanup_failure_publishes_degraded_health() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence.record_cleanup_failure(GameError::save_write_failed());
    assert!(matches!(
        persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
}

// ---------------------------------------------------------------------------
// record_background_failure stale generation
// ---------------------------------------------------------------------------

#[test]
fn record_background_failure_skips_stale_generation() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence.next_session_generation().unwrap();
    persistence.state.lock().unwrap().persistence_health = PersistenceHealthView::Healthy;
    persistence.record_background_failure(0, 1, true, GameError::save_write_failed());
    assert_eq!(
        persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
}

// ---------------------------------------------------------------------------
// record_background_success / record_blocking_success edge cases
// ---------------------------------------------------------------------------

#[test]
fn record_background_success_skips_stale_generation() {
    let persistence = ApplicationPersistence::ticket_only();
    persistence.next_session_generation().unwrap();
    let pending = persistence
        .pending_autosave_for_test(
            "ticket".into(),
            tokio::time::Instant::now() + Duration::from_secs(1),
        )
        .unwrap();
    persistence.state.lock().unwrap().persistence_health = PersistenceHealthView::Healthy;
    persistence.record_background_success(
        &pending,
        AutosaveWriteReceipt {
            session_generation: 0,
            durable_revision: 1,
            slot: SaveSlotRef::Auto { slot: 1 },
            save_id: "save-a".into(),
        },
        None,
    );
    assert_eq!(
        persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
}

#[test]
fn record_background_success_with_cleanup_diagnostic_publishes_degraded() {
    let persistence = ApplicationPersistence::ticket_only();
    let pending = persistence
        .pending_autosave_for_test(
            "ticket".into(),
            tokio::time::Instant::now() + Duration::from_secs(1),
        )
        .unwrap();
    persistence.record_background_success(
        &pending,
        AutosaveWriteReceipt {
            session_generation: 1,
            durable_revision: 1,
            slot: SaveSlotRef::Auto { slot: 1 },
            save_id: "save-a".into(),
        },
        Some(GameError::save_write_failed()),
    );
    assert!(matches!(
        persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
}

#[tokio::test(start_paused = true)]
async fn blocking_flush_with_manual_preferred_target_fails_with_save_write_failed() {
    let fixture = application_fixture_at_revision(0);
    set_revision(&fixture.persistence, 1);
    // Set autosave_target to a manual slot to simulate a corrupted preferred target.
    fixture.session.lock().unwrap().persistence.autosave_target =
        Some(SaveSlotRef::Manual { slot: 1 });
    let result = fixture
        .persistence
        .flush_session(FlushOperation::ManualSave)
        .await;
    // The manual preferred target causes execute_blocking_flush to fail.
    assert_eq!(result.unwrap_err().code, "saveWriteFailed");
    assert!(matches!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
}

// ---------------------------------------------------------------------------
// record_stale_write with pending match
// ---------------------------------------------------------------------------

#[test]
fn record_stale_write_clears_matching_pending() {
    let persistence = ApplicationPersistence::ticket_only();
    let pending = persistence
        .pending_autosave_for_test(
            "ticket".into(),
            tokio::time::Instant::now() + Duration::from_secs(1),
        )
        .unwrap();
    persistence.record_stale_write(&pending);
    assert!(persistence.state.lock().unwrap().pending_autosave.is_none());
    assert_eq!(
        persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 3)]
async fn same_scene_advance_after_in_flight_write_started_carries_png_across_stale_discard() {
    use crate::game::save::schema::ThumbnailDescriptorV1;
    use crate::game::test_support::png_fixture;

    let fixture = application_fixture_at_revision(0);
    set_revision(&fixture.persistence, 1);
    let scene = ("chapter_1".to_owned(), "scene".to_owned());
    fixture.filesystem.pause_staging();

    let request = fixture
        .persistence
        .notify_durable_commit_for_scene(1, 1, scene.clone())
        .unwrap();
    fixture
        .persistence
        .submit_thumbnail(&request.ticket, &png_fixture(320, 180))
        .unwrap();
    std::thread::sleep(AUTOSAVE_DEBOUNCE + Duration::from_millis(50));
    tokio::time::timeout(Duration::from_secs(2), fixture.filesystem.wait_for_stage())
        .await
        .unwrap();

    // Advance in the same scene while revision 1's write is paused mid-stage.
    set_revision(&fixture.persistence, 2);
    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(1, 2, scene)
        .is_none());

    fixture.filesystem.release_staging();
    tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            if fixture
                .persistence
                .last_successful_write()
                .is_some_and(|receipt| receipt.durable_revision == 2)
            {
                return;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    })
    .await
    .expect("revision 2 autosave should commit after revision 1 discards as stale");

    // Stale rev 1 discards all 3 staged files (thumbnail, available envelope,
    // and fallback unavailable envelope); rev 2 installs its thumbnail and
    // available envelope (2 installs) and discards its 1 unselected fallback.
    assert_eq!(fixture.filesystem.discarded_count(), 4);
    assert_eq!(fixture.filesystem.installed_count(), 2);
    let receipt = fixture.persistence.last_successful_write().unwrap();
    let envelope = crate::game::save::storage::read_save_envelope(
        fixture.filesystem.as_ref(),
        &fixture.persistence.root,
        receipt.slot,
        &receipt.save_id,
    )
    .unwrap();
    assert!(matches!(
        envelope.thumbnail,
        ThumbnailDescriptorV1::Available { .. }
    ));
}

#[tokio::test(start_paused = true)]
async fn notify_without_thumbnail_for_scene_ignores_stale_session_generation() {
    let fixture = application_fixture_at_revision(0);
    let scene = ("chapter_1".to_owned(), "scene".to_owned());
    fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .next_session_generation = 2;

    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(1, 1, scene)
        .is_none());

    let state = fixture.persistence.state.lock().unwrap();
    assert!(state.pending_autosave.is_none());
    assert!(state.failed_write.is_none());
}

#[tokio::test(start_paused = true)]
async fn notify_without_thumbnail_for_scene_rejects_regressing_revision_and_unchanged_failed_revision(
) {
    let scene = ("chapter_1".to_owned(), "scene".to_owned());

    // Sub-case A: regressing revision must not overwrite newer pending autosave.
    let fixture = application_fixture_at_revision(0);
    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(1, 2, scene.clone())
        .is_none());
    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(1, 1, scene.clone())
        .is_none());
    assert_eq!(
        fixture
            .persistence
            .state
            .lock()
            .unwrap()
            .pending_autosave
            .as_ref()
            .map(|pending| pending.durable_revision),
        Some(2)
    );

    // Sub-case B: unchanged failed revision stays Degraded with no pending autosave.
    let failed_fixture = application_fixture_at_revision(0);
    failed_fixture.persistence.record_background_failure(
        1,
        2,
        false,
        GameError::save_write_failed(),
    );
    assert!(failed_fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(1, 2, scene)
        .is_none());
    assert!(failed_fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .pending_autosave
        .is_none());
    assert!(matches!(
        failed_fixture.persistence.persistence_health(),
        PersistenceHealthView::Degraded { .. }
    ));
}

#[tokio::test(start_paused = true)]
async fn notify_without_thumbnail_for_scene_clears_capturing_activity_when_carrying_png_past_expired_ticket(
) {
    use crate::game::save::application::CaptureTerminalResult;
    use crate::game::test_support::png_fixture;

    let fixture = application_fixture_at_revision(0);
    let scene = ("chapter_1".to_owned(), "scene".to_owned());
    let activities = Arc::new(Mutex::new(Vec::new()));
    let activities_clone = Arc::clone(&activities);
    fixture.persistence.subscribe(
        |_| {},
        move |view| activities_clone.lock().unwrap().push(view),
    );

    let r1 = fixture
        .persistence
        .notify_durable_commit_for_scene(1, 1, scene.clone())
        .unwrap();
    fixture
        .persistence
        .submit_thumbnail(&r1.ticket, &png_fixture(320, 180))
        .unwrap();

    // Issue a non-terminal autosave ticket without clearing carried_scene_thumbnail,
    // then expire its deadline so Case 1 skips rebinding while record.terminal is None.
    let r2 = fixture.persistence.notify_durable_commit(1, 2).unwrap();
    assert_eq!(
        fixture.persistence.thumbnail_activity(),
        ThumbnailActivityView::Capturing
    );
    {
        let mut state = fixture.persistence.state.lock().unwrap();
        state.tickets.get_mut(&r2.ticket).unwrap().deadline_at = tokio::time::Instant::now();
    }

    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(1, 3, scene)
        .is_none());
    assert_eq!(
        fixture.persistence.thumbnail_activity(),
        ThumbnailActivityView::Idle
    );
    assert_eq!(
        activities.lock().unwrap().last().cloned(),
        Some(ThumbnailActivityView::Idle)
    );
    let state = fixture.persistence.state.lock().unwrap();
    let pending = state.pending_autosave.as_ref().unwrap();
    assert_eq!(pending.durable_revision, 3);
    assert!(matches!(
        state
            .tickets
            .get(&pending.ticket)
            .and_then(|record| record.terminal.as_ref()),
        Some(CaptureTerminalResult::Available(_))
    ));
}

#[tokio::test(start_paused = true)]
async fn notify_without_thumbnail_for_scene_starts_fresh_capture_when_pending_capture_is_different_scene(
) {
    let fixture = application_fixture_at_revision(0);
    let r1 = fixture
        .persistence
        .notify_durable_commit_for_scene(1, 1, ("chapter_1".to_owned(), "scene_a".to_owned()))
        .unwrap();

    let r2 = fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(
            1,
            2,
            ("chapter_1".to_owned(), "scene_b".to_owned()),
        )
        .expect("different scene should issue a fresh capture ticket");

    assert_ne!(r2.ticket, r1.ticket);
    assert_eq!(
        fixture
            .persistence
            .state
            .lock()
            .unwrap()
            .pending_autosave_scene,
        Some(("chapter_1".to_owned(), "scene_b".to_owned()))
    );
}

#[tokio::test(start_paused = true)]
async fn notify_without_thumbnail_for_scene_clears_carried_thumbnail_from_previous_scene() {
    use crate::game::test_support::png_fixture;

    let fixture = application_fixture_at_revision(0);
    let r1 = fixture
        .persistence
        .notify_durable_commit_for_scene(1, 1, ("chapter_1".to_owned(), "scene_a".to_owned()))
        .unwrap();
    fixture
        .persistence
        .submit_thumbnail(&r1.ticket, &png_fixture(320, 180))
        .unwrap();
    {
        let mut state = fixture.persistence.state.lock().unwrap();
        state.pending_autosave = None;
        state.pending_autosave_scene = None;
        assert!(state.carried_scene_thumbnail.is_some());
    }

    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(
            1,
            2,
            ("chapter_1".to_owned(), "scene_b".to_owned()),
        )
        .is_none());

    let state = fixture.persistence.state.lock().unwrap();
    assert!(state.carried_scene_thumbnail.is_none());
    assert_eq!(
        state.pending_autosave_scene,
        Some(("chapter_1".to_owned(), "scene_b".to_owned()))
    );
}

#[tokio::test(start_paused = true)]
async fn notify_without_thumbnail_for_scene_requests_fresh_capture_after_carried_same_scene_write()
{
    use crate::game::test_support::png_fixture;

    let fixture = application_fixture_at_revision(0);
    let scene_a = ("chapter_1".to_owned(), "scene_a".to_owned());
    let scene_b = ("chapter_1".to_owned(), "scene_b".to_owned());
    let r1 = fixture
        .persistence
        .notify_durable_commit_for_scene(1, 1, scene_a.clone())
        .unwrap();
    fixture
        .persistence
        .submit_thumbnail(&r1.ticket, &png_fixture(320, 180))
        .unwrap();

    // Same-scene no-thumbnail commit enters Case 2 (thumbnail_capture_required = false).
    assert!(fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(1, 2, scene_a)
        .is_none());
    assert!(
        !fixture
            .persistence
            .state
            .lock()
            .unwrap()
            .pending_autosave
            .as_ref()
            .unwrap()
            .thumbnail_capture_required
    );

    // Switching scenes before the Case 2 write finishes must still request a fresh capture.
    let r3 = fixture
        .persistence
        .notify_durable_commit_without_thumbnail_for_scene(1, 3, scene_b.clone())
        .expect("scene change after Case 2 carried write must request a fresh capture");

    assert_ne!(r3.ticket, r1.ticket);
    let state = fixture.persistence.state.lock().unwrap();
    assert_eq!(state.pending_autosave_scene, Some(scene_b));
    assert!(state.carried_scene_thumbnail.is_none());
}

// ---------------------------------------------------------------------------
// execute_blocking_flush with manual preferred target
// ---------------------------------------------------------------------------

// (covered by blocking_flush_with_manual_preferred_target_fails_with_save_write_failed above)
