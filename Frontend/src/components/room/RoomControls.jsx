import { TrackToggle } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { Mic, MicOff, MonitorUp, MonitorX } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import Avatar from '../Avatar';

export default function RoomControls({ user, isMicrophoneEnabled, isScreenShareEnabled }) {
  // Захват аудио при демонстрации всего экрана: хотим системный звук (другие
  // приложения, уведомления и т.п.), но не звук нашей же вкладки — иначе голоса
  // участников, которые уже играют у демонстрирующего, попадут обратно в его
  // демку и создадут эхо на всю комнату. restrictOwnAudio делает это точечно,
  // не отключая системный звук целиком. Поддерживается не всеми браузерами,
  // поэтому включаем его только если браузер о нём знает.
  const screenAudioOptions = useMemo(() => {
    const supportsRestrictOwnAudio =
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getSupportedConstraints?.().restrictOwnAudio;

    return supportsRestrictOwnAudio ? { restrictOwnAudio: true } : true;
  }, []);

  // Мобильные браузеры (Chrome/Safari/Firefox для Android и iOS) не реализуют
  // Screen Capture API вообще — там нет самого navigator.mediaDevices.getDisplayMedia,
  // поэтому демонстрацию экрана со смартфона нельзя начать в принципе. Определяем
  // это заранее, чтобы не показывать рабочую на вид, но нефункциональную кнопку.
  const isScreenShareSupported = useMemo(
    () =>
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function',
    [],
  );

  // Короткое сообщение об ошибке демонстрации экрана (например, отказано в
  // доступе). Показываем рядом с кнопками управления и убираем через время.
  const [screenShareError, setScreenShareError] = useState(null);

  useEffect(() => {
    if (!screenShareError) return undefined;
    const timeoutId = setTimeout(() => setScreenShareError(null), 6000);
    return () => clearTimeout(timeoutId);
  }, [screenShareError]);

  return (
    <footer className="room-controls">
      <div className="self-chip">
        <Avatar
          name={user.username}
          src={user.avatar}
          size="sm"
        />

        <span>
          <strong>{user.username}</strong>
          <small>Подключён</small>
        </span>
      </div>

      <div className="room-control-buttons">
        <TrackToggle
          className="mic-toggle"
          source={Track.Source.Microphone}
          showIcon={false}
          captureOptions={{
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          }}
        >
          {isMicrophoneEnabled ? <Mic size={20} /> : <MicOff size={20} />}
        </TrackToggle>

        {isScreenShareSupported ? (
          <TrackToggle
            className="screen-toggle"
            source={Track.Source.ScreenShare}
            showIcon={false}
            captureOptions={{
              audio: screenAudioOptions,
              // Всегда запрашиваем 1080p30. При нехватке канала WebRTC
              // старается сохранить 30 FPS, снижая качество/битрейт картинки.
              resolution: {
                width: 1920,
                height: 1080,
                frameRate: 30,
              },
              contentHint: 'motion',
              // Не даём выбрать саму вкладку с этим приложением источником показа.
              selfBrowserSurface: 'exclude',
            }}
            publishOptions={{
              screenShareEncoding: {
                maxBitrate: 5_000_000,
                maxFramerate: 30,
                priority: 'high',
              },
              // При просадках канала WebRTC в первую очередь уменьшает качество,
              // а не резко превращает 30 FPS в слайд-шоу.
              degradationPreference: 'maintain-framerate',
              simulcast: true,
            }}
            onDeviceError={(error) => {
              console.error('Ошибка демонстрации экрана:', error);
              setScreenShareError(
                'Не удалось включить демонстрацию экрана. Проверьте разрешения браузера и повторите попытку.',
              );
            }}
          >
            {isScreenShareEnabled ? (
              <MonitorX size={20} />
            ) : (
              <MonitorUp size={20} />
            )}
          </TrackToggle>
        ) : (
          // TrackToggle из @livekit/components-react всегда сбрасывает свой
          // disabled в false (управляется внутренним состоянием "pending"),
          // поэтому для реально нерабочего случая рендерим обычную кнопку,
          // а не пытаемся отключить TrackToggle пропом.
          <button
            type="button"
            className="screen-toggle"
            disabled
            title="Демонстрация экрана недоступна в мобильном браузере — откройте комнату с компьютера"
            aria-label="Демонстрация экрана недоступна на этом устройстве"
          >
            <MonitorUp size={20} />
          </button>
        )}
      </div>

      <span className="control-hint">
        {isMicrophoneEnabled ? 'Микрофон включён' : 'Микрофон выключен'}
        {' · '}
        {!isScreenShareSupported
          ? 'Демонстрация экрана недоступна на этом устройстве'
          : isScreenShareEnabled
            ? 'Идёт показ экрана'
            : 'Показ экрана выключен'}
      </span>

      {screenShareError && (
        <div className="error-banner control-error-banner">{screenShareError}</div>
      )}
    </footer>
  );
}
