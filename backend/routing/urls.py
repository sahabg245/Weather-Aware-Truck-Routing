from django.urls import path

from .views import AnalyzeRoutesView, SuggestPlacesView

urlpatterns = [
    path("analyze-routes/", AnalyzeRoutesView.as_view(), name="analyze-routes"),
    path("suggest-places/", SuggestPlacesView.as_view(), name="suggest-places"),
]
