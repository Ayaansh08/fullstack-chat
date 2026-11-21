from django.db.models import Q
from django.utils import timezone
from django.core.cache import cache
from accounts_social.models import Friendship, Profile


def are_friends(user_a, user_b) -> bool:
    """
    Check if two users have an accepted friendship.
    """
    if not user_a or not user_b:
        return False
    if not getattr(user_a, 'is_authenticated', False) or not getattr(user_b, 'is_authenticated', False):
        return False
    if user_a.id == user_b.id:
        return False

    return Friendship.objects.filter(
        (Q(from_user=user_a, to_user=user_b) | Q(from_user=user_b, to_user=user_a)),
        status=Friendship.STATUS_ACCEPTED
    ).exists()


def get_friend_ids(user) -> set:
    """
    Return the set of user IDs who are accepted friends with the given user.
    """
    if not user or not getattr(user, 'is_authenticated', False):
        return set()

    from_ids = Friendship.objects.filter(
        from_user=user,
        status=Friendship.STATUS_ACCEPTED
    ).values_list('to_user_id', flat=True)

    to_ids = Friendship.objects.filter(
        to_user=user,
        status=Friendship.STATUS_ACCEPTED
    ).values_list('from_user_id', flat=True)

    return set(from_ids).union(set(to_ids))


def touch_last_seen(user):
    """
    Update last_seen on activity (lightweight, throttled by cache key for 60s).
    """
    if not user or not getattr(user, 'is_authenticated', False):
        return

    cache_key = f"last_seen_touch_{user.id}"
    if cache.get(cache_key):
        return

    cache.set(cache_key, True, 60)
    Profile.objects.filter(user=user).update(last_seen=timezone.now())
