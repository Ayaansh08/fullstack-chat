import io
from PIL import Image
from django.core.files.uploadedfile import InMemoryUploadedFile
from rest_framework import serializers
from stories.models import Story, StoryView


class StoryCreateSerializer(serializers.ModelSerializer):
    type = serializers.ChoiceField(choices=Story.STORY_TYPE_CHOICES, source='story_type', default=Story.STORY_TYPE_TEXT)
    bg_color = serializers.CharField(source='background_color', required=False, default='#2F4A3A')

    class Meta:
        model = Story
        fields = (
            'id',
            'type',
            'image',
            'text',
            'bg_color',
            'caption',
            'created_at',
            'expires_at',
        )
        read_only_fields = ('id', 'created_at', 'expires_at')

    def validate_image(self, file_obj):
        if not file_obj:
            return file_obj

        if file_obj.size > 5 * 1024 * 1024:
            raise serializers.ValidationError("Story media size cannot exceed 5 MB.")

        try:
            img = Image.open(file_obj)
            fmt = img.format.upper()
            if fmt not in ['JPEG', 'PNG', 'WEBP', 'GIF']:
                raise serializers.ValidationError("Unsupported image format. Allowed: JPEG, PNG, WEBP, GIF.")
        except Exception:
            raise serializers.ValidationError("Corrupt or invalid image file.")

        # Resize/compress with Pillow to maximum 1080x1920
        try:
            img.thumbnail((1080, 1920), Image.Resampling.LANCZOS if hasattr(Image, 'Resampling') else Image.ANTIALIAS)
            buffer = io.BytesIO()
            save_format = 'PNG' if fmt == 'PNG' else 'JPEG'
            img.save(buffer, format=save_format, quality=85)
            buffer.seek(0)

            ext = 'png' if save_format == 'PNG' else 'jpg'
            new_filename = f"{file_obj.name.rsplit('.', 1)[0]}.{ext}"

            return InMemoryUploadedFile(
                file=buffer,
                field_name='image',
                name=new_filename,
                content_type=f'image/{ext}',
                size=buffer.getbuffer().nbytes,
                charset=None
            )
        except Exception as e:
            raise serializers.ValidationError(f"Image processing error: {str(e)}")

    def validate(self, attrs):
        story_type = attrs.get('story_type', Story.STORY_TYPE_TEXT)
        if story_type == Story.STORY_TYPE_TEXT and not attrs.get('text', '').strip():
            raise serializers.ValidationError({"text": "Text dispatch content cannot be empty."})
        if story_type == Story.STORY_TYPE_IMAGE and not attrs.get('image'):
            raise serializers.ValidationError({"image": "An image file is required for photographic plate dispatches."})
        return attrs


class StoryViewerItemSerializer(serializers.ModelSerializer):
    username = serializers.CharField(source='viewer.username', read_only=True)
    display_name = serializers.CharField(source='viewer.profile.effective_display_name', read_only=True)

    class Meta:
        model = StoryView
        fields = ('username', 'display_name', 'viewed_at')
