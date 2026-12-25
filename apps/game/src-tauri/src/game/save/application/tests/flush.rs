use super::helpers::application_fixture_at;
use crate::game::save::application::{
    session::SessionPersistence, AppSession, ApplicationPersistence, AutosaveWriteReceipt,
    FlushOperation, FlushOutcome, PersistenceHealthView, THUMBNAIL_CAPTURE_TIMEOUT,
};
use crate::game::save::schema::{SaveSlotRef, ThumbnailDescriptorV1};
use crate::game::test_support::{
    empty_engine_with_scene, investigation_scene_with_intro, png_fixture,
};
#[tokio::test]
async fn fresh_revision_zero_flush_is_a_physical_no_op() {
    let fixture = application_fixture_at(1, 0);
    assert_eq!(
        fixture
            .persistence
            .flush_session(FlushOperation::ManualSave)
            .await
            .unwrap(),
        FlushOutcome::Noop {
            session_generation: 1,
            durable_revision: 0,
        }
    );
}

#[tokio::test]
async fn fresh_revision_zero_flush_never_enters_the_writer() {
    let fixture = application_fixture_at(1, 0);

    assert_eq!(
        fixture
            .persistence
            .flush_session(FlushOperation::ReturnToTitle)
            .await
            .unwrap(),
        FlushOutcome::Noop {
            session_generation: 1,
            durable_revision: 0,
        }
    );
    assert_eq!(fixture.filesystem.installed_count(), 0);
    assert!(fixture.persistence.last_successful_write().is_none());
    assert!(fixture
        .session
        .lock()
        .unwrap()
        .persistence
        .autosave_target
        .is_none());
}

#[tokio::test]
async fn blocking_flush_writes_once_then_becomes_idempotent_without_advancing_revision() {
    let fixture = application_fixture_at(1, 0);
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 1;
    let first = fixture
        .persistence
        .flush_session(FlushOperation::ManualSave)
        .await
        .unwrap();
    assert!(matches!(first, FlushOutcome::Written { .. }));
    let second = fixture
        .persistence
        .flush_session(FlushOperation::ManualSave)
        .await
        .unwrap();
    assert!(matches!(second, FlushOutcome::Noop { .. }));
    assert_eq!(fixture.filesystem.max_concurrent_mutations(), 1);
    assert_eq!(
        fixture.persistence.persistence_health(),
        PersistenceHealthView::Healthy
    );
    assert_eq!(fixture.session.lock().unwrap().durable_revision(), Some(1));
}

#[tokio::test]
async fn loaded_baseline_flushes_only_after_a_newer_revision() {
    let fixture = application_fixture_at(7, 44);
    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::InGameLoad)
            .await
            .unwrap(),
        FlushOutcome::Noop {
            session_generation: 7,
            durable_revision: 44,
        }
    ));
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 45;
    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::InGameLoad)
            .await
            .unwrap(),
        FlushOutcome::Written {
            session_generation: 7,
            durable_revision: 45,
            ..
        }
    ));
}

#[test]
fn same_generation_baseline_or_written_revision_covers_every_flush_boundary() {
    let mut persistence = SessionPersistence::for_installed_engine(9, 12, None);
    persistence.record_written(&AutosaveWriteReceipt {
        session_generation: 9,
        durable_revision: 18,
        slot: SaveSlotRef::Auto { slot: 2 },
        save_id: "550e8400-e29b-41d4-a716-446655440001".into(),
    });

    for operation in [
        FlushOperation::ManualSave,
        FlushOperation::InGameLoad,
        FlushOperation::ReturnToTitle,
        FlushOperation::Exit,
    ] {
        assert_eq!(persistence.flush_revision(operation, 12), None);
        assert_eq!(persistence.flush_revision(operation, 18), None);
        assert_eq!(persistence.flush_revision(operation, 19), Some(19));
    }
}

#[test]
fn prior_generation_revision_900_cannot_suppress_new_generation_revision_1() {
    let mut persistence = SessionPersistence::for_installed_engine(2, 0, None);
    persistence.record_written(&AutosaveWriteReceipt {
        session_generation: 1,
        durable_revision: 900,
        slot: SaveSlotRef::Auto { slot: 5 },
        save_id: "550e8400-e29b-41d4-a716-446655440002".into(),
    });

    assert!(persistence.written_revision.is_none());
    assert_eq!(
        persistence.flush_revision(FlushOperation::ReturnToTitle, 1),
        Some(1)
    );
    assert!(persistence.autosave_target.is_none());
}

#[test]
fn installed_sessions_receive_monotonic_generations() {
    let persistence = ApplicationPersistence::new();
    assert_eq!(persistence.next_session_generation().unwrap(), 1);
    assert_eq!(persistence.next_session_generation().unwrap(), 2);
    assert_eq!(persistence.next_session_generation().unwrap(), 3);
}

#[test]
fn installed_session_baseline_and_target_come_from_the_installed_engine() {
    let engine = test_engine(44);
    let source = SaveSlotRef::Auto { slot: 4 };
    let session = AppSession::installed(engine, 8, Some(source));

    assert_eq!(session.durable_revision(), Some(44));
    assert_eq!(session.persistence.generation, 8);
    assert_eq!(session.persistence.flush_baseline_revision, 44);
    assert_eq!(session.persistence.autosave_target, Some(source));
}

#[tokio::test]
async fn flush_and_manual_save_decisions_do_not_advance_durable_revision() {
    for operation in [FlushOperation::ReturnToTitle, FlushOperation::ManualSave] {
        let fixture = application_fixture_at(4, 20);
        fixture
            .session
            .lock()
            .unwrap()
            .engine
            .as_mut()
            .unwrap()
            .durable_revision = 27;

        assert!(matches!(
            fixture.persistence.flush_session(operation).await.unwrap(),
            FlushOutcome::Written {
                durable_revision: 27,
                ..
            }
        ));
        assert_eq!(fixture.session.lock().unwrap().durable_revision(), Some(27));
    }
}

#[tokio::test(start_paused = true)]
async fn blocking_flush_cancels_same_revision_debounce_before_it_enters_writer() {
    let fixture = application_fixture_at(3, 0);
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 1;
    assert!(fixture.persistence.notify_durable_commit(3, 1).is_some());

    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::ReturnToTitle)
            .await
            .unwrap(),
        FlushOutcome::Written { .. }
    ));
    assert_eq!(fixture.filesystem.installed_count(), 1);

    tokio::time::advance(THUMBNAIL_CAPTURE_TIMEOUT).await;
    for _ in 0..5 {
        tokio::task::yield_now().await;
    }
    assert_eq!(fixture.filesystem.installed_count(), 1);
}

#[tokio::test(start_paused = true)]
async fn blocking_flush_preserves_a_terminal_thumbnail_from_the_covered_autosave() {
    let fixture = application_fixture_at(3, 0);
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 1;
    let request = fixture.persistence.notify_durable_commit(3, 1).unwrap();
    fixture
        .persistence
        .submit_thumbnail(&request.ticket, &png_fixture(320, 180))
        .unwrap();

    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::ReturnToTitle)
            .await
            .unwrap(),
        FlushOutcome::Written { .. }
    ));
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
async fn autosaves_keep_one_slot_and_one_image_per_scene() {
    let fixture = application_fixture_at(3, 0);
    let set_revision = |revision| {
        let mut session = fixture.session.lock().unwrap();
        session.engine.as_mut().unwrap().durable_revision = revision;
    };
    let written = || {
        let receipt = fixture.persistence.last_successful_write().unwrap();
        let envelope = crate::game::save::storage::read_save_envelope(
            fixture.filesystem.as_ref(),
            &fixture.persistence.root,
            receipt.slot,
            &receipt.save_id,
        )
        .unwrap();
        (receipt, envelope)
    };
    let flush = || async {
        fixture
            .persistence
            .flush_session(FlushOperation::ManualSave)
            .await
            .unwrap()
    };

    set_revision(1);
    let request = fixture.persistence.notify_durable_commit(3, 1).unwrap();
    fixture
        .persistence
        .submit_thumbnail(&request.ticket, &png_fixture(320, 180))
        .unwrap();
    flush().await;
    let (first, _) = written();

    set_revision(2);
    flush().await;
    let (second, envelope) = written();
    assert_eq!(second.slot, first.slot, "same scene reuses its slot");
    assert!(matches!(
        envelope.thumbnail,
        ThumbnailDescriptorV1::Available { ref object_id, .. } if *object_id == second.save_id
    ));
    crate::game::save::storage::read_save_thumbnail(
        fixture.filesystem.as_ref(),
        &fixture.persistence.root,
        second.slot,
        &second.save_id,
    )
    .unwrap();

    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .jump_to_scene("chapter_1", "investigation_scene_1")
        .unwrap();
    flush().await;
    let (third, envelope) = written();
    assert_ne!(third.slot, second.slot, "a new scene leaves the old one");
    assert_eq!(envelope.thumbnail, ThumbnailDescriptorV1::Unavailable);
    crate::game::save::storage::read_save_envelope(
        fixture.filesystem.as_ref(),
        &fixture.persistence.root,
        second.slot,
        &second.save_id,
    )
    .unwrap();
}

#[tokio::test(start_paused = true)]
async fn blocking_flush_discards_an_older_autosave_thumbnail() {
    let fixture = application_fixture_at(3, 0);
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 2;
    let request = fixture.persistence.notify_durable_commit(3, 1).unwrap();
    fixture
        .persistence
        .submit_thumbnail(&request.ticket, &png_fixture(320, 180))
        .unwrap();

    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::ReturnToTitle)
            .await
            .unwrap(),
        FlushOutcome::Written { .. }
    ));
    let receipt = fixture.persistence.last_successful_write().unwrap();
    let envelope = crate::game::save::storage::read_save_envelope(
        fixture.filesystem.as_ref(),
        &fixture.persistence.root,
        receipt.slot,
        &receipt.save_id,
    )
    .unwrap();
    assert_eq!(envelope.thumbnail, ThumbnailDescriptorV1::Unavailable);
}

#[tokio::test(start_paused = true)]
async fn blocking_flush_recovers_carried_png_after_worker_claims_ticket() {
    let fixture = application_fixture_at(3, 0);
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 1;
    let scene = ("chapter_1".to_owned(), "scene".to_owned());
    let request = fixture
        .persistence
        .notify_durable_commit_for_scene(3, 1, scene)
        .unwrap();
    fixture
        .persistence
        .submit_thumbnail(&request.ticket, &png_fixture(320, 180))
        .unwrap();
    // Simulate the background worker having already removed the ticket record
    // before the blocking flush runs.
    fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .tickets
        .remove(&request.ticket);

    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::ReturnToTitle)
            .await
            .unwrap(),
        FlushOutcome::Written { .. }
    ));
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
async fn blocking_flush_recovers_carried_png_after_failed_write_at_same_revision() {
    let fixture = application_fixture_at(3, 0);
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 1;
    let scene = ("chapter_1".to_owned(), "scene".to_owned());
    let request = fixture
        .persistence
        .notify_durable_commit_for_scene(3, 1, scene)
        .unwrap();
    fixture
        .persistence
        .submit_thumbnail(&request.ticket, &png_fixture(320, 180))
        .unwrap();

    // Background write failure clears pending_autosave and pending_autosave_scene
    // while carried_scene_thumbnail remains stored.
    fixture.persistence.record_background_failure(
        3,
        1,
        true,
        crate::game::GameError::save_write_failed(),
    );
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .pending_autosave
        .is_none());

    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::ReturnToTitle)
            .await
            .unwrap(),
        FlushOutcome::Written { .. }
    ));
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
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .failed_autosave_scene
        .is_none());
}

#[tokio::test(start_paused = true)]
async fn blocking_flush_retry_recovers_carried_png_after_failed_flush() {
    let fixture = application_fixture_at(3, 0);
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 1;
    let scene = ("chapter_1".to_owned(), "scene".to_owned());
    let request = fixture
        .persistence
        .notify_durable_commit_for_scene(3, 1, scene)
        .unwrap();
    fixture
        .persistence
        .submit_thumbnail(&request.ticket, &png_fixture(320, 180))
        .unwrap();

    // First blocking flush cancels pending_autosave then fails inside execute_blocking_flush.
    fixture.session.lock().unwrap().persistence.autosave_target =
        Some(SaveSlotRef::Manual { slot: 1 });
    assert!(fixture
        .persistence
        .flush_session(FlushOperation::ReturnToTitle)
        .await
        .is_err());

    // Retrying at the same revision with autosave target cleared must still recover the carried PNG.
    fixture.session.lock().unwrap().persistence.autosave_target = None;
    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::ReturnToTitle)
            .await
            .unwrap(),
        FlushOutcome::Written { .. }
    ));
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
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .failed_autosave_scene
        .is_none());
}

#[tokio::test(start_paused = true)]
async fn blocking_flush_does_not_attribute_older_pending_scene_to_newer_failed_revision() {
    let fixture = application_fixture_at(3, 0);
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 1;
    let scene_a = ("chapter_1".to_owned(), "scene_a".to_owned());
    let request = fixture
        .persistence
        .notify_durable_commit_for_scene(3, 1, scene_a)
        .unwrap();
    fixture
        .persistence
        .submit_thumbnail(&request.ticket, &png_fixture(320, 180))
        .unwrap();

    // Advance durable revision to 2 without registering a rev-2 pending entry
    // (simulating a newer revision covered by the flush).
    fixture
        .session
        .lock()
        .unwrap()
        .engine
        .as_mut()
        .unwrap()
        .durable_revision = 2;

    // First blocking flush cancels rev 1's pending autosave and fails on rev 2.
    fixture.session.lock().unwrap().persistence.autosave_target =
        Some(SaveSlotRef::Manual { slot: 1 });
    assert!(fixture
        .persistence
        .flush_session(FlushOperation::ReturnToTitle)
        .await
        .is_err());

    // Rev 1's scene must NOT be recorded as failed_autosave_scene for rev 2.
    assert!(fixture
        .persistence
        .state
        .lock()
        .unwrap()
        .failed_autosave_scene
        .is_none());

    // Retrying rev 2 must NOT attach scene_a's carried PNG.
    fixture.session.lock().unwrap().persistence.autosave_target = None;
    assert!(matches!(
        fixture
            .persistence
            .flush_session(FlushOperation::ReturnToTitle)
            .await
            .unwrap(),
        FlushOutcome::Written { .. }
    ));
    let receipt = fixture.persistence.last_successful_write().unwrap();
    let envelope = crate::game::save::storage::read_save_envelope(
        fixture.filesystem.as_ref(),
        &fixture.persistence.root,
        receipt.slot,
        &receipt.save_id,
    )
    .unwrap();
    assert_eq!(envelope.thumbnail, ThumbnailDescriptorV1::Unavailable);
}

fn test_engine(revision: u64) -> crate::game::GameEngine {
    let mut engine = empty_engine_with_scene(investigation_scene_with_intro("scene", vec![]), 1);
    engine.durable_revision = revision;
    engine
}
