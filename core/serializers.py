from django.contrib.auth.models import User
from django.shortcuts import get_object_or_404
from rest_framework import serializers
from rest_framework.serializers import ModelSerializer, CharField, DateTimeField
from core.models import MessageModel


class MessageModelSerializer(ModelSerializer):
    user = CharField(source='user.username', read_only=True)
    recipient = CharField(source='recipient.username')
    body = CharField(required=False, allow_blank=True, default='')
    ciphertext = CharField(required=False, allow_blank=True, allow_null=True)
    iv = CharField(required=False, allow_blank=True, allow_null=True)
    key_version = serializers.IntegerField(required=False, default=1)
    is_encrypted = serializers.BooleanField(required=False, default=False)

    def validate_recipient(self, value):
        username = value.get('username') if isinstance(value, dict) else value
        if not User.objects.filter(username=username).exists():
            raise serializers.ValidationError(f"Recipient user '{username}' does not exist.")
        return value

    def validate(self, attrs):
        is_encrypted = attrs.get('is_encrypted', False)
        if is_encrypted:
            if not attrs.get('ciphertext'):
                raise serializers.ValidationError({"ciphertext": "Ciphertext is required for encrypted messages."})
            if not attrs.get('iv'):
                raise serializers.ValidationError({"iv": "IV is required for encrypted messages."})
        else:
            body = attrs.get('body', '')
            if not body or not body.strip():
                raise serializers.ValidationError({"body": "Message content cannot be empty."})
            attrs['body'] = body.strip()
        return attrs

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
                           body=validated_data.get('body', ''),
                           ciphertext=validated_data.get('ciphertext', None),
                           iv=validated_data.get('iv', None),
                           key_version=validated_data.get('key_version', 1),
                           is_encrypted=validated_data.get('is_encrypted', False),
                           user=user)
        msg.save()
        return msg

    class Meta:
        model = MessageModel
        fields = ('id', 'user', 'recipient', 'timestamp', 'body', 'ciphertext', 'iv', 'key_version', 'is_encrypted')


class ConversationSerializer(serializers.Serializer):
    id = serializers.IntegerField(read_only=True)
    username = serializers.CharField(read_only=True)
    last_message = serializers.CharField(read_only=True, allow_null=True)
    last_timestamp = DateTimeField(read_only=True, allow_null=True)


class UserModelSerializer(ModelSerializer):
    class Meta:
        model = User
        fields = ('username',)
