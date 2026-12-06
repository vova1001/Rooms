import { useTracks } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import useScreenShareStats from './useScreenShareStats';

// Safari (в т.ч. десктопный) и некоторые старые мобильные браузеры до сих
// пор требуют префиксованные версии Fullscreen API.
function getFullscreenElement() {
  return (
    document.fullscreenElement ||
    document.webkitFullscreenElement ||
    document.mozFullScreenElement ||
    document.msFullscreenElement ||
    null
  );
}

function exitFullscreenCompat() {
  const exit =
    document.exitFullscreen ||
    document.webkitExitFullscreen ||
    document.mozCancelFullScreen ||
    document.msExitFullscreen;

  if (!exit) return Promise.resolve();
  return exit.call(document);
}

// iOS Safari вообще не поддерживает Fullscreen API для произвольных
// элементов (только для <video> через нестандартный webkitEnterFullscreen),
// поэтому при отсутствии requestFullscreen у контейнера разворачиваем во
// весь экран сам видео-элемент демонстрации.
function requestFullscreenCompat(container) {
  const request =
    container.requestFullscreen ||
    container.webkitRequestFullscreen ||
    container.mozRequestFullScreen ||
    container.msRequestFullscreen;

  if (request) return request.call(container);

  const video = container.querySelector('video');
  if (video?.webkitEnterFullscreen) {
    video.webkitEnterFullscreen();
    return Promise.resolve();
  }

  return Promise.reject(new Error('Полноэкранный режим не поддерживается в этом браузере'));
}

function trackKey(trackRef) {
  return (
    trackRef.publication?.trackSid ||
    `${trackRef.participant.identity}-screen`
  );
}

export default function useRoomScreenShare(isScreenShareEnabled, localParticipant) {
  const screenContainerRef = useRef(null);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Какую демонстрацию сейчас смотрит локальный пользователь. null — никакую
  // (свёрнуто в обычный вид комнаты), даже если кто-то продолжает делиться
  // экраном в фоне.
  const [viewedTrackKey, setViewedTrackKey] = useState(null);
  // true, если пользователь сам закрыл просмотр — тогда не переоткрываем
  // его автоматически при следующем обновлении списка демок.
  const manuallyClosedRef = useRef(false);

  // Громкость демонстрации хранится отдельно на каждого участника (по identity),
  // поэтому переключение между демками её не сбрасывает.
  const [screenVolumes, setScreenVolumes] = useState({});

  const screenTracks = useTracks([
    {
      source: Track.Source.ScreenShare,
      withPlaceholder: false,
    },
  ]);

  const screenAudioTracks = useTracks([
    {
      source: Track.Source.ScreenShareAudio,
      withPlaceholder: false,
    },
  ]);

  useEffect(() => {
    if (screenTracks.length === 0) {
      setViewedTrackKey(null);
      manuallyClosedRef.current = false;
      return;
    }

    const stillExists = screenTracks.some(
      (trackRef) => trackKey(trackRef) === viewedTrackKey,
    );

    if (stillExists || manuallyClosedRef.current) return;

    const latest = screenTracks[screenTracks.length - 1];
    setViewedTrackKey(trackKey(latest));
  }, [screenTracks, viewedTrackKey]);

  const activeTrack = screenTracks.find(
    (trackRef) => trackKey(trackRef) === viewedTrackKey,
  );

  const activeScreenTrack = activeTrack?.publication?.track;
  const screenStats = useScreenShareStats(activeScreenTrack);

  const localScreenTrack = isScreenShareEnabled
    ? localParticipant?.getTrackPublication(Track.Source.ScreenShare)?.track
    : null;
  const localScreenStats = useScreenShareStats(localScreenTrack);

  const isViewingScreenShare = Boolean(activeTrack);
  const isViewingOwnScreen =
    isViewingScreenShare && activeTrack?.participant.identity === localParticipant?.identity;
  const otherActiveShares = Math.max(0, screenTracks.length - (isViewingScreenShare ? 1 : 0));

  const selectParticipantDemo = (identity) => {
    const trackRef = screenTracks.find((t) => t.participant.identity === identity);
    if (!trackRef) return;

    const key = trackKey(trackRef);

    if (viewedTrackKey === key) {
      manuallyClosedRef.current = true;
      setViewedTrackKey(null);
    } else {
      manuallyClosedRef.current = false;
      setViewedTrackKey(key);
    }
  };

  const closeDemoView = async () => {
    if (getFullscreenElement() === screenContainerRef.current) {
      try {
        await exitFullscreenCompat();
      } catch (error) {
        console.error('Не удалось выйти из полноэкранного режима:', error);
      }
    }

    manuallyClosedRef.current = true;
    setViewedTrackKey(null);
  };

  const setScreenVolumeFor = (identity, value) => {
    setScreenVolumes((prev) => ({ ...prev, [identity]: value }));
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(getFullscreenElement() === screenContainerRef.current);
    };

    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
    document.addEventListener('mozfullscreenchange', handleFullscreenChange);
    document.addEventListener('MSFullscreenChange', handleFullscreenChange);

    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
      document.removeEventListener('mozfullscreenchange', handleFullscreenChange);
      document.removeEventListener('MSFullscreenChange', handleFullscreenChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    const container = screenContainerRef.current;

    if (!container) return;

    try {
      if (getFullscreenElement() === container) {
        await exitFullscreenCompat();
        return;
      }

      await requestFullscreenCompat(container);
    } catch (error) {
      console.error('Не удалось открыть полноэкранный режим:', error);
    }
  };

  return {
    screenContainerRef,
    isFullscreen,
    viewedTrackKey,
    screenTracks,
    screenAudioTracks,
    activeTrack,
    screenStats,
    localScreenTrack,
    localScreenStats,
    isViewingScreenShare,
    isViewingOwnScreen,
    otherActiveShares,
    selectParticipantDemo,
    closeDemoView,
    screenVolumes,
    setScreenVolumeFor,
    toggleFullscreen,
  };
}
