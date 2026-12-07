import { useRoomContext } from '@livekit/components-react';
import { RoomEvent } from 'livekit-client';
import { useEffect } from 'react';

/* ===========================
   Звук входа/выхода участника
=========================== */

let sharedAudioContext = null;

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;

  if (!sharedAudioContext) {
    sharedAudioContext = new AudioContextClass();
  }

  if (sharedAudioContext.state === 'suspended') {
    sharedAudioContext.resume().catch(() => {});
  }

  return sharedAudioContext;
}

// Короткий синтезированный сигнал (без внешних аудиофайлов): восходящие
// две ноты — кто-то вошёл, нисходящие — кто-то вышел.
function playPresenceChime(kind) {
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const notes = kind === 'join' ? [523.25, 659.25] : [659.25, 493.88];
    const noteDuration = 0.13;

    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.value = freq;

      const start = now + i * noteDuration;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + noteDuration);

      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + noteDuration + 0.02);
    });
  } catch (error) {
    console.error('Не удалось воспроизвести звук уведомления:', error);
  }
}

export default function useRoomPresenceSound() {
  const livekitRoom = useRoomContext();
  // Звуковой сигнал при входе/выходе участника из комнаты.
  useEffect(() => {
    if (!livekitRoom) return undefined;

    const handleParticipantConnected = () => playPresenceChime('join');
    const handleParticipantDisconnected = () => playPresenceChime('leave');

    livekitRoom.on(RoomEvent.ParticipantConnected, handleParticipantConnected);
    livekitRoom.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

    return () => {
      livekitRoom.off(RoomEvent.ParticipantConnected, handleParticipantConnected);
      livekitRoom.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
    };
  }, [livekitRoom]);
}
