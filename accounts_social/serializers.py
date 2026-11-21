import io
from PIL import Image
from django.contrib.auth.models import User
from django.core.files.uploadedfile import InMemoryUploadedFile
from rest_framework import serializers
from accounts_social.models import Profile, Friendship
from accounts_social.services import are_friends


class ProfileSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)
    email = serializers.EmailField(source='user.email', read_only=True)
    created_at = serializers.DateTimeField(source='user.date_joined', read_only=True)
    avatar_url = serializers.SerializerMethodField()
    status = serializers.CharField(source='status_text', required=False)

    class Meta:
        model = Profile
        fields = (
            'username',
            'display_name',
            'avatar',
            'avatar_url',
            'bio',
            'status',
            'custom_status',
            'email',
            'created_at',
            'last_seen',
        )
        read_only_fields = ('username', 'email', 'created_at', 'last_seen', 'avatar_url')
        extra_kwargs = {
            'avatar': {'write_only': True, 'required': False}
        }

    def get_avatar_url(self, obj):
        if obj.avatar:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.avatar.url)
            return obj.avatar.url
        return ''

    def validate_avatar(self, file_obj):
        if not file_obj:
            return file_obj

        # 5 MB max limit
        if file_obj.size > 5 * 1024 * 1024:
            raise serializers.ValidationError("Avatar file size cannot exceed 5 MB.")

        try:
            image = Image.open(file_obj)
            image_format = image.format.upper()
            if image_format not in ['JPEG', 'PNG', 'WEBP', 'GIF']:
                raise serializers.ValidationError("Unsupported image format. Allowed: JPEG, PNG, WEBP, GIF.")
        except Exception:
            raise serializers.ValidationError("Invalid or corrupt image file.")

        # Square center crop and resize to max 512x512
        try:
            width, height = image.size
            crop_size = min(width, height)
            left = (width - crop_size) // 2
            top = (height - crop_size) // 2
            right = left + crop_size
            bottom = top + crop_size

            cropped = image.crop((left, top, right, bottom))
            cropped.thumbnail((512, 512), Image.Resampling.LANCZOS if hasattr(Image, 'Resampling') else Image.ANTIALIAS)

            buffer = io.BytesIO()
            save_format = 'PNG' if image_format == 'PNG' else 'JPEG'
            cropped.save(buffer, format=save_format, quality=90)
            buffer.seek(0)

            ext = 'png' if save_format == 'PNG' else 'jpg'
            new_filename = f"{file_obj.name.rsplit('.', 1)[0]}.{ext}"

            return InMemoryUploadedFile(
                file=buffer,
                field_name='avatar',
                name=new_filename,
                content_type=f'image/{ext}',
                size=buffer.getbuffer().nbytes,
                charset=None
            )
        except Exception as e:
            raise serializers.ValidationError(f"Image processing failed: {str(e)}")


class OtherUserProfileSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='user.username', read_only=True)
    avatar_url = serializers.SerializerMethodField()
    status = serializers.CharField(source='status_text', read_only=True)
    is_friend = serializers.SerializerMethodField()

    class Meta:
        model = Profile
        fields = (
            'username',
            'display_name',
            'avatar_url',
            'bio',
            'status',
            'custom_status',
            'last_seen',
            'is_friend',
        )

    def get_avatar_url(self, obj):
        if obj.avatar:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.avatar.url)
            return obj.avatar.url
        return ''

    def get_is_friend(self, obj):
        request = self.context.get('request')
        if request and request.user.is_authenticated:
            return are_friends(request.user, obj.user)
        return False


class FriendUserSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(source='profile.effective_display_name', read_only=True)
    avatar_url = serializers.SerializerMethodField()
    bio = serializers.CharField(source='profile.bio', read_only=True)
    status = serializers.CharField(source='profile.status_text', read_only=True)
    custom_status = serializers.CharField(source='profile.custom_status', read_only=True)
    last_seen = serializers.DateTimeField(source='profile.last_seen', read_only=True)

    class Meta:
        model = User
        fields = (
            'id',
            'username',
            'display_name',
            'avatar_url',
            'bio',
            'status',
            'custom_status',
            'last_seen',
        )

    def get_avatar_url(self, obj):
        if hasattr(obj, 'profile') and obj.profile.avatar:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.profile.avatar.url)
            return obj.profile.avatar.url
        return ''


class FriendshipRequestCreateSerializer(serializers.Serializer):
    username = serializers.CharField(required=True)
    note = serializers.CharField(required=False, allow_blank=True, default='')

    def validate_username(self, value):
        if not User.objects.filter(username=value).exists():
            raise serializers.ValidationError(f"User '{value}' does not exist.")
        return value


class UserSearchSerializer(serializers.ModelSerializer):
    display_name = serializers.CharField(source='profile.effective_display_name', read_only=True)
    avatar_url = serializers.SerializerMethodField()
    bio = serializers.CharField(source='profile.bio', read_only=True)
    relationship_status = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            'id',
            'username',
            'display_name',
            'avatar_url',
            'bio',
            'relationship_status',
        )

    def get_avatar_url(self, obj):
        if hasattr(obj, 'profile') and obj.profile.avatar:
            request = self.context.get('request')
            if request:
                return request.build_absolute_uri(obj.profile.avatar.url)
            return obj.profile.avatar.url
        return ''

    def get_relationship_status(self, obj):
        request = self.context.get('request')
        if not request or not request.user.is_authenticated:
            return 'none'
        user = request.user
        if are_friends(user, obj):
            return 'friend'

        # Check pending outgoing
        if Friendship.objects.filter(from_user=user, to_user=obj, status=Friendship.STATUS_PENDING).exists():
            return 'pending_outgoing'

        # Check incoming
        if Friendship.objects.filter(from_user=obj, to_user=user, status=Friendship.STATUS_PENDING).exists():
            return 'incoming_request'

        return 'none'
