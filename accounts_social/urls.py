from django.urls import path
from accounts_social import views

urlpatterns = [
    path('friends/', views.FriendsListView.as_view(), name='friends-list'),
    path('friends/<str:username>/', views.UnfriendView.as_view(), name='unfriend'),
    path('requests/', views.FriendRequestsView.as_view(), name='friend-requests'),
    path('requests/<int:pk>/accept/', views.AcceptFriendRequestView.as_view(), name='friend-request-accept'),
    path('requests/<int:pk>/decline/', views.DeclineFriendRequestView.as_view(), name='friend-request-decline'),
    path('requests/<int:pk>/', views.CancelFriendRequestView.as_view(), name='friend-request-cancel'),
    path('search/', views.UserSearchView.as_view(), name='user-search'),
    path('profile/', views.OwnProfileView.as_view(), name='own-profile'),
    path('profile/<str:username>/', views.OtherUserProfileView.as_view(), name='other-profile'),
]
