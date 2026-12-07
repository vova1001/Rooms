import { VideoTrack } from '@livekit/components-react';
import { Maximize2, Minimize2, MonitorUp, Users, X } from 'lucide-react';
import ParticipantTile from './ParticipantTile';

function ScreenMetrics({ stats, label = 'LIVE', compact = false }) {
  return (
    <div
      className={`screen-metrics ${stats.ready ? 'is-ready' : ''} ${compact ? 'is-compact' : ''}`}
      aria-label="Статистика демонстрации экрана"
    >
      <div className="screen-metrics-live">
        <span className="screen-metrics-dot" aria-hidden="true" />
        {label}
      </div>

      <div className="screen-metric">
        <span>FPS</span>
        <strong>{stats.ready ? Math.round(stats.fps) : '—'}</strong>
      </div>

      <div className="screen-metric">
        <span>BITRATE</span>
        <strong>{stats.ready ? `${stats.bitrateMbps.toFixed(2)} Mbps` : '—'}</strong>
      </div>

      <div className="screen-metric">
        <span>RTT</span>
        <strong>
          {stats.ready && stats.rttMs > 0 ? `${Math.round(stats.rttMs)} ms` : '—'}
        </strong>
      </div>

      <div className="screen-metric screen-metric-secondary">
        <span>LOSS</span>
        <strong>{stats.ready ? `${stats.packetLoss.toFixed(1)}%` : '—'}</strong>
      </div>

      <div className="screen-metric screen-metric-secondary">
        <span>JITTER</span>
        <strong>
          {stats.ready && stats.jitterMs > 0 ? `${Math.round(stats.jitterMs)} ms` : '—'}
        </strong>
      </div>

      {stats.width > 0 && stats.height > 0 && (
        <div className="screen-metric screen-metric-secondary">
          <span>RES</span>
          <strong>{stats.width}×{stats.height}</strong>
        </div>
      )}
    </div>
  );
}

export default function RoomStage({ eventsOpen, participants, user, screen, isScreenShareEnabled }) {
  const {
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
  } = screen;

  return (
    <main
      style={eventsOpen ? { display: 'none' } : undefined}
      className={`stage ${
        isViewingScreenShare ? 'stage-sharing' : ''
      }`}
    >
      {!isViewingScreenShare && (
        <div className="stage-copy">
          <span className="stage-badge">
            <Users size={15} />
            {participants.length} онлайн
          </span>

          <h2>Вы в эфире</h2>

          <p>
            {screenTracks.length > 0
              ? 'Кто-то демонстрирует экран — нажмите на аватар участника со значком экрана, чтобы посмотреть.'
              : 'Говорите свободно. Здесь нет лишних элементов — только люди и голос.'}
          </p>
        </div>
      )}

      {isViewingScreenShare && (
        <section
          ref={screenContainerRef}
          className={`screen-share-stage ${
            isFullscreen ? 'is-fullscreen' : ''
          }`}
        >
          <div className="screen-share-toolbar">
            <div className="screen-share-label">
              <MonitorUp size={15} />
              <span>
                Демонстрация экрана
                {' — '}
                {activeTrack?.participant.name ||
                  activeTrack?.participant.identity}
              </span>
              {otherActiveShares > 0 && (
                <span
                  className="screen-share-more-hint"
                  title="Нажмите «Демонстрирует экран» на карточке другого участника, чтобы переключиться"
                >
                  +{otherActiveShares}
                </span>
              )}
            </div>

            <div className="screen-share-toolbar-actions">
              <button
                className="screen-fullscreen-button"
                type="button"
                onClick={toggleFullscreen}
                title={
                  isFullscreen
                    ? 'Выйти из полноэкранного режима'
                    : 'Открыть на весь экран'
                }
                aria-label={
                  isFullscreen
                    ? 'Выйти из полноэкранного режима'
                    : 'Открыть демонстрацию на весь экран'
                }
              >
                {isFullscreen ? (
                  <Minimize2 size={19} />
                ) : (
                  <Maximize2 size={19} />
                )}
              </button>

              <button
                className="screen-close-button"
                type="button"
                onClick={closeDemoView}
                title="Закрыть демонстрацию"
                aria-label="Закрыть демонстрацию экрана"
              >
                <X size={19} />
              </button>
            </div>
          </div>

          <div className="screen-share-content">
            {activeTrack && (
              <>
                <VideoTrack
                  key={viewedTrackKey}
                  trackRef={activeTrack}
                  className="screen-share-video"
                />

                <ScreenMetrics
                  stats={screenStats}
                  label={isViewingOwnScreen ? 'ВАША ДЕМКА' : 'LIVE'}
                />
              </>
            )}
          </div>
        </section>
      )}

      {isScreenShareEnabled && localScreenTrack && !isViewingOwnScreen && (
        <div className="self-screen-metrics-panel">
          <ScreenMetrics
            stats={localScreenStats}
            label="ВАША ДЕМКА"
            compact
          />
        </div>
      )}

      <div className="participant-grid">
        {participants.map((participant) => {
          const screenAudioTrackRef = screenAudioTracks.find(
            (trackRef) => trackRef.participant.identity === participant.identity,
          );

          return (
            <ParticipantTile
              key={participant.identity}
              participant={participant}
              isSelf={participant.identity === user.id}
              selfAvatar={user.avatar}
              isBeingViewed={
                isViewingScreenShare &&
                activeTrack?.participant.identity === participant.identity
              }
              onSelectDemo={selectParticipantDemo}
              screenAudioTrack={screenAudioTrackRef?.publication?.track}
              screenVolume={screenVolumes[participant.identity] ?? 100}
              onScreenVolumeChange={(value) =>
                setScreenVolumeFor(participant.identity, value)
              }
            />
          );
        })}
      </div>
    </main>
  );
}
