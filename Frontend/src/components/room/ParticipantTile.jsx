import { useParticipantInfo } from '@livekit/components-react';
import { Mic, MicOff, MonitorPlay, MoreVertical, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Avatar from '../Avatar';

const VOLUME_MAX = 200;

// Gateway кладёт в токен LiveKit metadata вида {"avatar": "..."}.
// Разбираем аккуратно: у старых токенов metadata может не быть вовсе.
function parseParticipantMetadata(metadata) {
  if (!metadata) return {};
  try {
    const data = JSON.parse(metadata);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function VolumeIcon({ volume, size = 14 }) {
  if (volume === 0) return <VolumeX size={size} />;
  if (volume < 100) return <Volume1 size={size} />;
  return <Volume2 size={size} />;
}

/**
 * Закрывает всплывающее меню по клику вне его, скроллу или ресайзу окна.
 */
function useOutsideDismiss(open, onClose, refs) {
  useEffect(() => {
    if (!open) return undefined;

    const handlePointer = (event) => {
      const insideAny = refs.some((ref) => ref.current?.contains(event.target));
      if (!insideAny) onClose();
    };

    // На мобильных синтетический mousedown после touchend приходит с
    // задержкой, поэтому дублируем обработчик на touchstart — иначе тап
    // вне меню на телефоне закрывает его не сразу или не закрывает вовсе.
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('touchstart', handlePointer, { passive: true });

    // Закрываем меню при реальном скролле страницы наружу, но НЕ при
    // resize: на телефонах innerHeight/innerWidth меняется сам по себе
    // (скрытие адресной строки, появление системной клавиатуры) прямо во
    // время обычного перетаскивания ползунка внутри этого же меню — из-за
    // чего попап раньше закрывался посреди взаимодействия с ним.
    window.addEventListener('scroll', onClose, true);

    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('touchstart', handlePointer);
      window.removeEventListener('scroll', onClose, true);
    };
  }, [open, onClose, refs]);
}

/**
 * Всплывающая панель, отрисованная порталом в document.body,
 * чтобы не обрезаться скроллящимися/overflow-контейнерами.
 */
function PopoverMenu({ open, anchorRect, popoverRef, children }) {
  if (!open || !anchorRect) return null;

  const style = {
    position: 'fixed',
    bottom: Math.max(12, window.innerHeight - anchorRect.top + 8),
    right: Math.max(12, window.innerWidth - anchorRect.right),
  };

  return createPortal(
    <div className="popover-menu" style={style} ref={popoverRef}>
      {children}
    </div>,
    document.body,
  );
}

function VolumeSlider({ value, onChange, label }) {
  const fillPercent = Math.min(100, (value / VOLUME_MAX) * 100);

  return (
    <div className="volume-slider-row">
      <VolumeIcon volume={value} />

      <input
        type="range"
        min="0"
        max={VOLUME_MAX}
        step="1"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="volume-slider"
        style={{ '--volume-fill': `${fillPercent}%` }}
        aria-label={label}
      />

      <span className="volume-value">{value}%</span>
    </div>
  );
}

export default function ParticipantTile({
  participant,
  isSelf,
  selfAvatar,
  isBeingViewed,
  onSelectDemo,
  screenAudioTrack,
  screenVolume,
  onScreenVolumeChange,
}) {
  const [volume, setVolume] = useState(100);
  const [mutedForMe, setMutedForMe] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState(null);

  const buttonRef = useRef(null);
  const popoverRef = useRef(null);
  const menuRefs = useMemo(() => [buttonRef, popoverRef], []);

  const micEnabled = participant.isMicrophoneEnabled;
  const isSharingScreen = participant.isScreenShareEnabled;

  // Громкость применяется только локально для текущего пользователя
  // и не влияет на то, что слышат остальные участники комнаты.
  useEffect(() => {
    if (isSelf) return;
    if (typeof participant.setVolume !== 'function') return;
    try {
      participant.setVolume(mutedForMe ? 0 : volume / 100);
    } catch (error) {
      console.error('Не удалось изменить громкость участника:', error);
    }
  }, [participant, isSelf, volume, mutedForMe]);

  // Звук демонстрации экрана этого участника продолжает играть в фоне, даже
  // если вы сейчас смотрите чью-то ещё демку — поэтому громкость применяется
  // независимо от того, открыта ли она у вас на экране прямо сейчас.
  useEffect(() => {
    if (!screenAudioTrack || typeof screenAudioTrack.setVolume !== 'function') return;
    try {
      screenAudioTrack.setVolume(screenVolume / 100);
    } catch (error) {
      console.error('Не удалось изменить громкость демонстрации:', error);
    }
  }, [screenAudioTrack, screenVolume]);

  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useOutsideDismiss(menuOpen, closeMenu, menuRefs);

  const toggleMenu = (event) => {
    event.stopPropagation();
    if (!menuOpen) {
      setAnchorRect(buttonRef.current.getBoundingClientRect());
    }
    setMenuOpen((prev) => !prev);
  };

  // useParticipantInfo перерисует плитку, если metadata участника изменится.
  const { metadata } = useParticipantInfo({ participant });
  const displayName = participant.name || participant.identity;
  const avatar = parseParticipantMetadata(metadata).avatar || (isSelf ? selfAvatar : '');

  const statusText = isSelf
    ? 'Это вы'
    : mutedForMe
      ? 'Заглушён для вас'
      : participant.isSpeaking
        ? 'Говорит'
        : 'Слушает';

  return (
    <article
      className={`participant-card ${
        participant.isSpeaking ? 'speaking' : ''
      }`}
    >
      <Avatar name={displayName} src={avatar} size="lg" />

      <div>
        <strong>{displayName}</strong>
        <span>{statusText}</span>

        {isSharingScreen && (
          <button
            type="button"
            className={`share-indicator ${isBeingViewed ? 'is-active' : ''}`}
            onClick={() => onSelectDemo(participant.identity)}
          >
            <MonitorPlay size={12} />
            {isBeingViewed ? 'Демка открыта — свернуть' : 'Демонстрирует экран — смотреть'}
          </button>
        )}
      </div>

      <span
        className={`participant-status ${
          micEnabled ? 'mic-on' : 'mic-off'
        }`}
        title={micEnabled ? 'Микрофон включён' : 'Микрофон выключен'}
      >
        {micEnabled ? <Mic size={15} /> : <MicOff size={15} />}
      </span>

      {!isSelf && (
        <>
          <button
            ref={buttonRef}
            type="button"
            className={`participant-menu-trigger ${
              menuOpen || mutedForMe ? 'active' : ''
            }`}
            onClick={toggleMenu}
            aria-haspopup="true"
            aria-expanded={menuOpen}
            aria-label={`Настройки участника ${displayName}`}
            title="Настройки участника"
          >
            <MoreVertical size={16} />
          </button>

          <PopoverMenu
            open={menuOpen}
            anchorRect={anchorRect}
            popoverRef={popoverRef}
          >
            <div className="participant-popover-header">{displayName}</div>

            <button
              type="button"
              className={`popover-toggle-row ${mutedForMe ? 'is-on' : ''}`}
              onClick={() => setMutedForMe((prev) => !prev)}
            >
              <span>Выключить микрофон для себя</span>
              <span className="toggle-switch" aria-hidden="true">
                <span className="toggle-knob" />
              </span>
            </button>

            <div className="popover-divider" />

            <div
              className={`popover-volume ${mutedForMe ? 'is-disabled' : ''}`}
            >
              <span className="popover-label">Громкость участника</span>
              <VolumeSlider
                value={volume}
                onChange={setVolume}
                label={`Громкость участника ${displayName}`}
              />
            </div>

            {screenAudioTrack && (
              <>
                <div className="popover-divider" />

                <div className="popover-volume">
                  <span className="popover-label">Громкость демонстрации</span>
                  <VolumeSlider
                    value={screenVolume}
                    onChange={onScreenVolumeChange}
                    label={`Громкость демонстрации ${displayName}`}
                  />
                </div>
              </>
            )}
          </PopoverMenu>
        </>
      )}
    </article>
  );
}
