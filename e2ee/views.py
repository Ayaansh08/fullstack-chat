from django.contrib.auth.models import User
from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated

from e2ee.models import UserPublicKey
from e2ee.serializers import UserPublicKeySerializer
from accounts_social.services import are_friends, touch_last_seen


class OwnPublicKeyView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        touch_last_seen(request.user)
        try:
            pub_key = request.user.e2ee_public_key
        except UserPublicKey.DoesNotExist:
            return Response({'error': 'No public key published for this user.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = UserPublicKeySerializer(pub_key)
        return Response(serializer.data)

    def post(self, request):
        touch_last_seen(request.user)
        serializer = UserPublicKeySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        pub_key, created = UserPublicKey.objects.update_or_create(
            user=request.user,
            defaults={
                'public_key': serializer.validated_data['public_key'],
                'key_version': serializer.validated_data.get('key_version', 1)
            }
        )
        out_serializer = UserPublicKeySerializer(pub_key)
        return Response(out_serializer.data, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class UserPublicKeyDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, username):
        touch_last_seen(request.user)
        target_user = get_object_or_404(User, username=username)

        # Only friends or self can retrieve public key
        if target_user != request.user and not are_friends(request.user, target_user):
            return Response(
                {'error': 'You can only obtain public keys for accepted correspondents.'},
                status=status.HTTP_403_FORBIDDEN
            )

        try:
            pub_key = target_user.e2ee_public_key
        except UserPublicKey.DoesNotExist:
            return Response(
                {'error': f"User '{username}' has not published an encryption key."},
                status=status.HTTP_404_NOT_FOUND
            )

        serializer = UserPublicKeySerializer(pub_key)
        return Response(serializer.data)
