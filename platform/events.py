from platform.models import ActivityEvent


def track(event_type, user=None):
    """
    Record an activity event for analytics.
    Strictly records metadata only (event_type, user, timestamp) — never message content.
    """
    try:
        return ActivityEvent.objects.create(
            event_type=event_type,
            user=user if (user and getattr(user, 'is_authenticated', False)) else None
        )
    except Exception:
        # Analytics recording should never crash primary user workflows
        return None
