from django.urls import path

from . import views

urlpatterns = [
    path("health/", views.health),
    path("session/", views.create_session),
    path("streams/", views.create_stream),
    path("streams/list/", views.list_streams),
    path("streams/<uuid:stream_id>/stop/", views.stop_stream),
    path("admin/subscribe-token/", views.admin_subscribe_token),
    path("gateway/report/", views.gateway_report),
]
