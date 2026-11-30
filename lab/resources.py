"""One CPU training slot shared by the HTTP and guided experiment paths."""
import threading


TRAINING_SLOT = threading.BoundedSemaphore(1)


class TrainingBusy(RuntimeError):
    pass
