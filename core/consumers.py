
import json
from urllib.parse import parse_qs
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from django.contrib.auth.models import User
from django.core.cache import cache


class ChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        user = self.scope.get("user")
        if not user or not user.is_authenticated:
            session = self.scope.get("session")
            user_id = session.get("_auth_user_id") if session else None
            if not user_id:
                await self.close()
                return
        else:
            user_id = user.id

        self.user_id = str(user_id)
        self.joined_groups = []

        # Track active WS connections in cache
        await self.increment_active_ws()

        # Join individual user group for personal notifications
        self.user_group = f"{self.user_id}"
        await self.channel_layer.group_add(
            self.user_group,
            self.channel_name
        )
        self.joined_groups.append(self.user_group)

        # Check if connecting for a specific conversation
        target = self.scope.get("url_route", {}).get("kwargs", {}).get("target")
        if not target:
            query_string = self.scope.get("query_string", b"").decode("utf-8")
            qs = parse_qs(query_string)
            if "target" in qs and qs["target"]:
                target = qs["target"][0]
            elif "conversation" in qs and qs["conversation"]:
                target = qs["conversation"][0]

        if target:
            target_user = await self.get_user_by_username(target)
            if target_user:
                min_id = min(int(self.user_id), target_user.id)
                max_id = max(int(self.user_id), target_user.id)
                self.conv_group = f"chat_{min_id}_{max_id}"
                await self.channel_layer.group_add(
                    self.conv_group,
                    self.channel_name
                )
                self.joined_groups.append(self.conv_group)

        await self.accept()

    @database_sync_to_async
    def get_user_by_username(self, username):
        try:
            return User.objects.get(username=username)
        except User.DoesNotExist:
            return None

    @database_sync_to_async
    def increment_active_ws(self):
        try:
            if cache.get('active_ws_count') is None:
                cache.set('active_ws_count', 1, None)
            else:
                cache.incr('active_ws_count')
        except Exception:
            pass

    @database_sync_to_async
    def decrement_active_ws(self):
        try:
            val = cache.get('active_ws_count', 0)
            if val and val > 0:
                cache.decr('active_ws_count')
        except Exception:
            pass

    async def disconnect(self, close_code):
        await self.decrement_active_ws()
        for group in getattr(self, "joined_groups", []):
            await self.channel_layer.group_discard(
                group,
                self.channel_name
            )

    async def receive(self, text_data=None, bytes_data=None):
        # REST API is used for message operations per project synopsis;
        # keep receive safe against unexpected payloads.
        pass

    async def recieve_group_message(self, event):
        message = event.get('message')
        await self.send(text_data=json.dumps({
            'message': message
        }))

    async def friend_request(self, event):
        await self.send(text_data=json.dumps({
            'event': 'friend.request',
            'data': event.get('data', {})
        }))

    async def friend_accepted(self, event):
        await self.send(text_data=json.dumps({
            'event': 'friend.accepted',
            'data': event.get('data', {})
        }))

    async def story_new(self, event):
        await self.send(text_data=json.dumps({
            'event': 'story.new',
            'data': event.get('data', {})
        }))

    async def unread_update(self, event):
        await self.send(text_data=json.dumps({
            'event': 'unread.update',
            'data': event.get('data', {})
        }))