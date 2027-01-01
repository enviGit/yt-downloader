use std::sync::{Mutex, MutexGuard, PoisonError};

use tokio::sync::oneshot;

use crate::downloader::interrupt_tree;

#[derive(Default)]
struct Active {
    cancel: Option<oneshot::Sender<()>>,
    pid: Option<u32>,
}

#[derive(Default)]
pub struct Session(Mutex<Option<Active>>);

pub struct SessionGuard<'a>(&'a Session);

impl Session {
    pub fn begin(&self) -> Option<(SessionGuard<'_>, oneshot::Receiver<()>)> {
        let mut slot = self.lock();
        if slot.is_some() {
            return None;
        }
        let (cancel, receiver) = oneshot::channel();
        *slot = Some(Active {
            cancel: Some(cancel),
            pid: None,
        });
        Some((SessionGuard(self), receiver))
    }

    pub fn cancel(&self) {
        let sender = self.lock().as_mut().and_then(|active| active.cancel.take());
        if let Some(sender) = sender {
            let _ = sender.send(());
        }
    }

    pub fn shutdown(&self) {
        if let Some(pid) = self.lock().take().and_then(|active| active.pid) {
            interrupt_tree(pid);
        }
    }

    fn lock(&self) -> MutexGuard<'_, Option<Active>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl SessionGuard<'_> {
    pub fn attach(&self, pid: u32) {
        if let Some(active) = self.0.lock().as_mut() {
            active.pid = Some(pid);
        }
    }
}

impl Drop for SessionGuard<'_> {
    fn drop(&mut self) {
        self.0.lock().take();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_one_download_runs_at_a_time() {
        let session = Session::default();
        let first = session.begin();
        assert!(first.is_some());
        assert!(session.begin().is_none());
        drop(first);
        assert!(session.begin().is_some());
    }

    #[test]
    fn cancel_signals_the_active_download_once() {
        let session = Session::default();
        session.cancel();
        let (_guard, mut receiver) = session.begin().unwrap();
        session.cancel();
        session.cancel();
        assert_eq!(receiver.try_recv(), Ok(()));
    }

    #[test]
    fn shutdown_without_a_running_process_is_a_no_op() {
        let session = Session::default();
        session.shutdown();
        let _active = session.begin().unwrap();
        session.shutdown();
    }
}
