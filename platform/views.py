import csv
from datetime import datetime, timedelta
from django.utils import timezone
from django.db import transaction
from django.db.models import Count, Q
from django.contrib.auth.models import User
from django.contrib.auth.mixins import UserPassesTestMixin
from django.core.exceptions import PermissionDenied
from django.views.generic import TemplateView
from django.core.cache import cache
from django.http import HttpResponse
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
        return Response(calculate_unread_for_user(request.user))


class MarkConversationReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        touch_last_seen(request.user)
        target_username = request.data.get('username')
        if not target_username:
            return Response({'error': 'Username required.'}, status=status.HTTP_400_BAD_REQUEST)

        partner = get_object_or_404(User, username=target_username)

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

        updated_data = calculate_unread_for_user(request.user)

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
        sub, _ = PushSubscription.objects.update_or_create(
            user=request.user,
            endpoint=endpoint,
            defaults={'p256dh': keys.get('p256dh', ''), 'auth': keys.get('auth', '')}
        )

        return Response({'status': 'subscribed', 'id': sub.id})


def _resolve_date_range(query_params):
    now = timezone.now()
    period = query_params.get('period', '30d')

    if period == 'custom':
        start_str = query_params.get('start')
        end_str = query_params.get('end')
        if not start_str or not end_str:
            raise ValueError('Start and end dates are required for custom range.')
        try:
            start_dt = timezone.make_aware(datetime.strptime(start_str, '%Y-%m-%d'))
            end_dt = timezone.make_aware(datetime.strptime(end_str, '%Y-%m-%d')) + timedelta(days=1)
        except ValueError as exc:
            raise ValueError('Invalid date format. Use YYYY-MM-DD.') from exc
        if end_dt <= start_dt:
            raise ValueError('End date must be on or after start date.')
        days = max(1, (end_dt - start_dt).days)
        label = f'{start_str} to {end_str}'
        return period, start_dt, end_dt, days, label

    days = {'7d': 7, '30d': 30, '90d': 90}.get(period, 30)
    if period not in ('7d', '30d', '90d'):
        period = '30d'
    start_dt = now - timedelta(days=days)
    return period, start_dt, now, days, f'Last {days} days'


def _build_dashboard_payload(period, start_date, end_date, days, range_label):
    now = timezone.now()

    total_users = User.objects.count()
    active_ws = max(0, cache.get('active_ws_count', 0))

    total_reqs = Friendship.objects.count()
    accepted_reqs = Friendship.objects.filter(status=Friendship.STATUS_ACCEPTED).count()
    acceptance_rate = round((accepted_reqs / total_reqs * 100), 1) if total_reqs > 0 else 0.0

    period_messages = MessageModel.objects.filter(timestamp__gte=start_date, timestamp__lte=end_date).count()
    daily_letters = MessageModel.objects.filter(timestamp__gte=now - timedelta(days=1)).count()
    total_msgs = MessageModel.objects.count()
    enc_msgs = MessageModel.objects.filter(is_encrypted=True).count()
    verif_rate = round((enc_msgs / total_msgs * 100), 1) if total_msgs > 0 else 0.0
    total_stories = Story.objects.filter(created_at__gte=start_date, created_at__lte=end_date).count()

    bucket_days = min(days, 14)
    date_labels = []
    signup_counts = []
    story_counts = []
    message_counts = []

    anchor_end = end_date.replace(hour=0, minute=0, second=0, microsecond=0)
    for d in range(bucket_days):
        day_start = anchor_end - timedelta(days=bucket_days - 1 - d)
        day_end = day_start + timedelta(days=1)
        date_labels.append(day_start.strftime('%b %d'))

        signup_counts.append(
            ActivityEvent.objects.filter(
                event_type=ActivityEvent.EVENT_SIGNUP,
                timestamp__gte=day_start,
                timestamp__lt=day_end,
            ).count()
        )
        story_counts.append(
            ActivityEvent.objects.filter(
                event_type=ActivityEvent.EVENT_STORY_POSTED,
                timestamp__gte=day_start,
                timestamp__lt=day_end,
            ).count()
        )
        message_counts.append(
            MessageModel.objects.filter(
                timestamp__gte=day_start,
                timestamp__lt=day_end,
            ).count()
        )

    direct_msgs = MessageModel.objects.filter(is_encrypted=False, timestamp__gte=start_date, timestamp__lte=end_date).count()
    enc_dispatch = MessageModel.objects.filter(is_encrypted=True, timestamp__gte=start_date, timestamp__lte=end_date).count()

    days_names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    counts_grid = {d: [0] * 24 for d in range(7)}
    msg_events = ActivityEvent.objects.filter(
        event_type=ActivityEvent.EVENT_MESSAGE_SENT,
        timestamp__gte=start_date,
        timestamp__lte=end_date,
    )
    for evt in msg_events:
        counts_grid[evt.timestamp.weekday()][evt.timestamp.hour] += 1

    heatmap = [{'day': name, 'hours': counts_grid[i]} for i, name in enumerate(days_names)]

    top_senders = (
        MessageModel.objects.filter(timestamp__gte=start_date, timestamp__lte=end_date)
        .values('user__username', 'user__profile__display_name')
        .annotate(sent_count=Count('id'))
        .order_by('-sent_count')[:5]
    )

    top_users_data = []
    for s in top_senders:
        uname = s['user__username']
        dname = s['user__profile__display_name'] or uname
        st_count = Story.objects.filter(
            user__username=uname,
            created_at__gte=start_date,
            created_at__lte=end_date,
        ).count()
        top_users_data.append({
            'username': uname,
            'display_name': dname,
            'letters_sent': s['sent_count'],
            'stories_published': st_count,
            'last_active': 'Active',
        })

    return {
        'period': period,
        'as_of': now.isoformat(),
        'date_line': f'{range_label}. Updated just now.',
        'kpis': {
            'total_registered_users': total_users,
            'active_websockets_count': active_ws,
            'total_messages': period_messages,
            'friend_request_acceptance_rate': acceptance_rate,
            'daily_letters_dispatched': daily_letters,
            'encryption_verification_rate': verif_rate,
            'total_stories': total_stories,
        },
        'signups_timeline': {
            'labels': date_labels,
            'counts': signup_counts,
        },
        'messages_timeline': {
            'labels': date_labels,
            'counts': message_counts,
        },
        'stories_timeline': {
            'labels': date_labels,
            'counts': story_counts,
        },
        'messages_distribution': {
            'labels': ['Standard messages', 'Encrypted messages', 'Stories'],
            'counts': [direct_msgs, enc_dispatch, total_stories],
        },
        'hourly_heatmap': heatmap,
        'top_active_users': top_users_data,
    }


class DashboardAnalyticsAPIView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not request.user.is_staff:
            return Response(
                {'error': 'Staff access only.'},
                status=status.HTTP_403_FORBIDDEN
            )

        try:
            period, start_date, end_date, days, range_label = _resolve_date_range(request.query_params)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        cache_key = f"dash_stats_{period}_{request.query_params.get('start', '')}_{request.query_params.get('end', '')}"
        if not request.query_params.get('refresh'):
            cached = cache.get(cache_key)
            if cached:
                return Response(cached)

        response_data = _build_dashboard_payload(period, start_date, end_date, days, range_label)
        cache.set(cache_key, response_data, 60)
        return Response(response_data)


class DashboardCSVExportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not request.user.is_staff:
            return Response({'error': 'Staff access only.'}, status=status.HTTP_403_FORBIDDEN)

        try:
            period, start_date, end_date, days, range_label = _resolve_date_range(request.query_params)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        data = _build_dashboard_payload(period, start_date, end_date, days, range_label)
        filename = f"analytics-{timezone.now().strftime('%Y-%m-%d')}.csv"

        response = HttpResponse(content_type='text/csv; charset=utf-8')
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        writer = csv.writer(response)
        writer.writerow(['Metric', 'Value'])
        writer.writerow(['Users', data['kpis']['total_registered_users']])
        writer.writerow(['Live connections', data['kpis']['active_websockets_count']])
        writer.writerow(['Messages', data['kpis']['total_messages']])
        writer.writerow(['Friend accept rate (%)', data['kpis']['friend_request_acceptance_rate']])
        writer.writerow(['Stories', data['kpis']['total_stories']])
        writer.writerow([])
        writer.writerow(['User', 'Messages', 'Stories', 'Status'])
        for u in data['top_active_users']:
            writer.writerow([u['display_name'], u['letters_sent'], u['stories_published'], u['last_active']])
        return response


class StaffDashboardView(UserPassesTestMixin, TemplateView):
    template_name = 'dashboard.html'

    def test_func(self):
        return self.request.user.is_authenticated and self.request.user.is_staff

    def handle_no_permission(self):
        if self.request.user.is_authenticated:
            raise PermissionDenied('Staff access only.')
        return super().handle_no_permission()
