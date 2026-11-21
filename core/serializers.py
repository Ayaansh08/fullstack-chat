from django.contrib.auth.models import User
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.serializers import ModelSerializer, CharField, DateTimeField
from core.models import MessageModel


class MessageModelSerializer(ModelSerializer):
    user = CharField(source='user.username', read_only=True)
    recipient = CharField(source='recipient.username')

    def validate_body(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError("Message content cannot be empty.")
        return value.strip()

    def validate_recipient(self, value):
        username = value.get('username') if isinstance(value, dict) else value
        if not User.objects.filter(username=username).exists():
            raise serializers.ValidationError(f"Recipient user '{username}' does not exist.")
        return value

    def create(self, validated_data):
        user = self.context['request'].user
        recipient_username = validated_data['recipient']['username']
        recipient = get_object_or_404(User, username=recipient_username)
        if recipient == user:
            raise serializers.ValidationError({'recipient': 'Cannot send message to yourself.'})
        from accounts_social.services import are_friends
        if not are_friends(user, recipient):
            raise serializers.ValidationError({'error': 'You can only exchange messages with accepted friends.'})
        msg = MessageModel(recipient=recipient,
                           body=validated_data['body'],
                           user=user)
        msg.save()
        return msg

    class Meta:
        model = MessageModel
        fields = ('id', 'user', 'recipient', 'timestamp', 'body')


class ConversationSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    username = serializers.CharField(read_only=True)
    last_message = serializers.CharField(read_only=True, allow_null=True)
    last_timestamp = DateTimeField(read_only=True, allow_null=True)


class UserModelSerializer(ModelSerializer):
    class Meta:
        model = User
        fields = ('username',)
