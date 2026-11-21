from datetime import timedelta
from django.utils import timezone
from django.db import transaction
from django.db.models import Count, Q
from django.contrib.auth.models import User
from django.contrib.auth.mixins import UserPassesTestMixin
from django.views.generic import TemplateView
from django.core.cache import cache
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from core.models import MessageModel
from accounts_social.models import Friendship
from stories.models import Story
from platform.models import ConversationReadState, PushSubscription, ActivityEvent
from accounts_social.services import get_friend_ids, touch_last_seen


def calculate_unread_for_user(user):
    friend_ids = get_friend_ids(user)
    unread_map = {}
    total = 0

    read_states = {
        rs.partner_id: rs.last_read_message_id
        for rs in ConversationReadState.objects.filter(user=user)
    }

    friends = User.objects.filter(id__in=friend_ids)
    for friend in friends:
        last_id = read_states.get(friend.id) or 0
        count = MessageModel.objects.filter(
            recipient=user,
            user=friend,
            id__gt=last_id
        ).count()
        unread_map[friend.username] = count
        total += count

    return {
        'total_unread': total,
        'conversations': unread_map
    }


class UnreadCountsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        touch_last_seen(request.user)
        data = calculate_unread_for_user(request.user)
        return Response(data)


class MarkConversationReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        touch_last_seen(request.user)
        target_username = request.data.get('username')
        if not target_username:
            return Response({'error': 'Username required.'}, status=status.HTTP_400_BAD_REQUEST)

        partner = get_object_or_404(User, username=target_username)

        # Atomic update with select_for_update() inside a transaction
        with transaction.atomic():
            read_state, _ = ConversationReadState.objects.select_for_update().get_or_create(
                user=request.user,
                partner=partner
            )
            latest_msg = MessageModel.objects.filter(
                (Q(user=request.user, recipient=partner) |
                 Q(user=partner, recipient=request.user))
            ).order_by('-id').first()

            if latest_msg:
                read_state.last_read_message = latest_msg
                read_state.save()

        # Recalculate
        updated_data = calculate_unread_for_user(request.user)

        # Notify current user's active client
        channel_layer = get_channel_layer()
        if channel_layer:
            try:
                async_to_sync(channel_layer.group_send)(
                    str(request.user.id),
                    {
                        'type': 'unread_update',
                        'data': {
                            'username': partner.username,
                            'count': 0,
                            'total': updated_data['total_unread']
                        }
                    }
                )
            except Exception:
                pass

        return Response(updated_data)


class PushSettingsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        touch_last_seen(request.user)
        has_sub = PushSubscription.objects.filter(user=request.user).exists()
        return Response({
            'supported': True,
            'permission': 'granted' if has_sub else 'default'
        })

    def post(self, request):
        touch_last_seen(request.user)
        enabled = request.data.get('enabled', True)
        sub_data = request.data.get('subscription')

        if not enabled:
            PushSubscription.objects.filter(user=request.user).delete()
            return Response({'status': 'unsubscribed'})

        if not sub_data or not sub_data.get('endpoint'):
            return Response({'error': 'Subscription object required.'}, status=status.HTTP_400_BAD_REQUEST)

        endpoint = sub_data.get('endpoint')
        keys = sub_data.get('keys', {})
        p256dh = keys.get('p256dh', '')
        auth = keys.get('auth', '')

        sub, created = PushSubscription.objects.update_or_create(
            user=request.user,
            endpoint=endpoint,
            defaults={'p256dh': p256dh, 'auth': auth}
        )

        return Response({'status': 'subscribed', 'id': sub.id})


class DashboardAnalyticsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not request.user.is_staff:
            return Response(
                {'error': 'Broadsheet staff intelligence access is restricted to staff officers.'},
                status=status.HTTP_403_FORBIDDEN
            )

        period = request.query_params.get('period', '30d')
        days = 30
        if period == '7d':
            days = 7
        elif period == '90d':
            days = 90

        cache_key = f"broadsheet_stats_{period}"
        cached = cache.get(cache_key)
        if cached:
            return Response(cached)

        now = timezone.now()
        start_date = now - timedelta(days=days)

        # Real table aggregates
        total_users = User.objects.count()
        active_ws = cache.get('active_ws_count', 0)
        if active_ws < 0:
            active_ws = 0

        total_reqs = Friendship.objects.count()
        accepted_reqs = Friendship.objects.filter(status=Friendship.STATUS_ACCEPTED).count()
        acceptance_rate = round((accepted_reqs / total_reqs * 100), 1) if total_reqs > 0 else 0.0

        daily_letters = MessageModel.objects.filter(timestamp__gte=now - timedelta(days=1)).count()
        total_msgs = MessageModel.objects.count()
        enc_msgs = MessageModel.objects.filter(is_encrypted=True).count()
        verif_rate = round((enc_msgs / total_msgs * 100), 1) if total_msgs > 0 else 0.0

        # Signups timeline
        date_labels = []
        signup_counts = []
        story_counts = []

        for d in range(min(days, 14)):
            day_start = (now - timedelta(days=min(days, 14) - 1 - d)).replace(hour=0, minute=0, second=0, microsecond=0)
            day_end = day_start + timedelta(days=1)
            date_labels.append(day_start.strftime('%b %d'))

            s_count = ActivityEvent.objects.filter(
                event_type=ActivityEvent.EVENT_SIGNUP,
                timestamp__gte=day_start,
                timestamp__lt=day_end
            ).count()
            signup_counts.append(s_count)

            st_count = ActivityEvent.objects.filter(
                event_type=ActivityEvent.EVENT_STORY_POSTED,
                timestamp__gte=day_start,
                timestamp__lt=day_end
            ).count()
            story_counts.append(st_count)

        # Message distribution
        direct_letters = MessageModel.objects.filter(is_encrypted=False).count()
        enc_dispatch = MessageModel.objects.filter(is_encrypted=True).count()
        story_notes = Story.objects.count()

        # Heatmap (Day of week vs 24 hours) from ActivityEvent message_sent
        days_names = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
        heatmap = []
        msg_events = ActivityEvent.objects.filter(
            event_type=ActivityEvent.EVENT_MESSAGE_SENT,
            timestamp__gte=start_date
        )

        counts_grid = {d: [0] * 24 for d in range(7)}
        for evt in msg_events:
            weekday = evt.timestamp.weekday()
            hour = evt.timestamp.hour
            counts_grid[weekday][hour] += 1

        for i, name in enumerate(days_names):
            heatmap.append({
                'day': name,
                'hours': counts_grid[i]
            })

        # Top active users
        top_senders = MessageModel.objects.filter(timestamp__gte=start_date)\
            .values('user__username', 'user__profile__display_name')\
            .annotate(sent_count=Count('id'))\
            .order_by('-sent_count')[:5]

        top_users_data = []
        for s in top_senders:
            uname = s['user__username']
            dname = s['user__profile__display_name'] or uname
            st_count = Story.objects.filter(user__username=uname, created_at__gte=start_date).count()
            top_users_data.append({
                'username': uname,
                'display_name': dname,
                'letters_sent': s['sent_count'],
                'stories_published': st_count,
                'last_active': 'Active'
            })

        response_data = {
            'period': period,
            'as_of': now.isoformat(),
            'date_line': f"VOL. CXXIV ... No. {total_users * 13 + 42} — {now.strftime('%A, %B %d, %Y').upper()} — TWO SHILLINGS",
            'kpis': {
                'total_registered_users': total_users,
                'active_websockets_count': active_ws,
                'friend_request_acceptance_rate': acceptance_rate,
                'daily_letters_dispatched': daily_letters,
                'encryption_verification_rate': verif_rate,
            },
            'signups_timeline': {
                'labels': date_labels,
                'counts': signup_counts
            },
            'stories_timeline': {
                'labels': date_labels,
                'counts': story_counts
            },
            'messages_distribution': {
                'labels': ['Direct Letters', 'Encrypted Dispatch', 'Story Dispatches'],
                'counts': [direct_letters, enc_dispatch, story_notes]
            },
            'hourly_heatmap': heatmap,
            'top_active_users': top_users_data
        }

        cache.set(cache_key, response_data, 60)
        return Response(response_data)


class StaffDashboardView(UserPassesTestMixin, TemplateView):
    template_name = 'dashboard.html'

    def test_func(self):
        return self.request.user.is_authenticated and self.request.user.is_staff
