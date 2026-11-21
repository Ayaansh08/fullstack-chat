from django.urls import path
from stories import views

urlpatterns = [
    path('', views.StoryListCreateView.as_view(), name='stories-list-create'),
    path('<int:pk>/view/', views.StoryViewRecordView.as_view(), name='story-view'),
    path('<int:pk>/viewers/', views.StoryViewersListView.as_view(), name='story-viewers'),
    path('<int:pk>/', views.StoryDetailDeleteView.as_view(), name='story-delete'),
]
