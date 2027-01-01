import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Hash,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneOff,
  Plus,
  Send,
  User,
  Video,
  VideoOff,
  WifiOff,
} from 'lucide-react';
import { isStaticMode } from '../lib/staticMode';
import { privacyMonitor } from '../services/privacyMonitor';
import { realtimeClient, type RealtimeState } from '../services/realtimeClient';
import type { AppRuntimeProps, CommChannelItem } from '../types/os';

interface ActiveCallState {
  phase: 'incoming' | 'outgoing' | 'connected';
  callId: string;
  peerUserId: string;
  peerDisplayName: string;
  callKind: 'audio' | 'video';
  offerSdp?: RTCSessionDescriptionInit;
  startedAt?: number;
  muted: boolean;
  cameraOff: boolean;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function makeMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const MessengerApp: React.FC<AppRuntimeProps> = ({ user, layoutMode, notify }) => {
  const [rt, setRt] = useState<RealtimeState>(() => realtimeClient.getState());
  const [activeChannelId, setActiveChannelId] = useState<string>('room:general');
  const [draft, setDraft] = useState('');
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [call, setCall] = useState<ActiveCallState | null>(null);
  const [callElapsed, setCallElapsed] = useState(0);
  const [mediaError, setMediaError] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const typingSentRef = useRef(0);
  const callRef = useRef<ActiveCallState | null>(null);
  callRef.current = call;

  const isMobile = layoutMode === 'mobile';

  useEffect(() => {
    const unsub = realtimeClient.subscribe(() => setRt(realtimeClient.getState()));
    if (!isStaticMode()) realtimeClient.connect();
    return unsub;
  }, []);

  useEffect(() => {
    if (rt.status === 'connected' && activeChannelId) {
      realtimeClient.send({ type: 'chat:history', channelId: activeChannelId });
    }
  }, [rt.status, activeChannelId]);

  const cleanupMedia = useCallback(() => {
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) track.stop();
      localStreamRef.current = null;
    }
    privacyMonitor.setStateActivity('mic', false, 'Messenger');
    privacyMonitor.setStateActivity('camera', false, 'Messenger');
    remoteStreamRef.current = null;
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    setCall(null);
    setCallElapsed(0);
  }, []);

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [cleanupMedia]);

  useEffect(() => {
    if (call?.phase !== 'connected' || !call.startedAt) {
      setCallElapsed(0);
      return;
    }
    const id = window.setInterval(() => {
      setCallElapsed(Math.max(0, Math.floor((Date.now() - call.startedAt!) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [call?.phase, call?.startedAt]);

  const createPeerConnection = useCallback((peerUserId: string, callId: string, callKind: 'audio' | 'video') => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    pc.onicecandidate = (evt) => {
      if (evt.candidate) {
        realtimeClient.send({
          type: 'rtc:ice',
          targetUserId: peerUserId,
          callId,
          callKind,
          candidate: evt.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (evt) => {
      const stream = evt.streams[0];
      if (stream) {
        remoteStreamRef.current = stream;
        if (remoteVideoRef.current) {
          remoteVideoRef.current.srcObject = stream;
        }
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setCall((prev) =>
          prev && prev.callId === callId
            ? { ...prev, phase: 'connected', startedAt: prev.startedAt || Date.now() }
            : prev
        );
      } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
        cleanupMedia();
      }
    };

    return pc;
  }, [cleanupMedia]);

  useEffect(() => {
    return realtimeClient.onFrame((frame) => {
      const type = String(frame.type || '');
      if (type === 'rtc:offer') {
        if (callRef.current) {
          realtimeClient.send({
            type: 'rtc:reject',
            targetUserId: String(frame.fromUserId || ''),
            callId: String(frame.callId || ''),
          });
          return;
        }
        setMediaError(null);
        setCall({
          phase: 'incoming',
          callId: String(frame.callId || makeMessageId()),
          peerUserId: String(frame.fromUserId || ''),
          peerDisplayName: String(frame.fromDisplayName || 'Peer'),
          callKind: frame.callKind === 'video' ? 'video' : 'audio',
          offerSdp: frame.sdp as RTCSessionDescriptionInit,
          muted: false,
          cameraOff: frame.callKind !== 'video',
        });
      } else if (type === 'rtc:answer') {
        const pc = pcRef.current;
        if (pc && frame.sdp) {
          void pc.setRemoteDescription(new RTCSessionDescription(frame.sdp as RTCSessionDescriptionInit));
          setCall((prev) =>
            prev ? { ...prev, phase: 'connected', startedAt: prev.startedAt || Date.now() } : prev
          );
        }
      } else if (type === 'rtc:ice') {
        const pc = pcRef.current;
        if (pc && frame.candidate) {
          void pc.addIceCandidate(new RTCIceCandidate(frame.candidate as RTCIceCandidateInit)).catch(() => {});
        }
      } else if (type === 'rtc:reject') {
        notify('Call was declined.', 'info', 'messenger');
        cleanupMedia();
      } else if (type === 'rtc:hangup') {
        notify('Call ended.', 'info', 'messenger');
        cleanupMedia();
      }
    });
  }, [cleanupMedia, notify]);

  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
  }, [call?.phase, call?.callKind]);

  const startOutgoingCall = async (peerUserId: string, peerDisplayName: string, callKind: 'audio' | 'video') => {
    setMediaError(null);
    if (privacyMonitor.isBlocked('mic')) {
      privacyMonitor.recordBlockedAttempt('mic', 'Messenger', 'Audio call blocked by Security policy');
      setMediaError('Microphone access is blocked in Security settings.');
      return;
    }
    if (callKind === 'video' && privacyMonitor.isBlocked('camera')) {
      privacyMonitor.recordBlockedAttempt('camera', 'Messenger', 'Video call blocked by Security policy');
      setMediaError('Camera access is blocked in Security settings.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setMediaError('Audio/video calling is unavailable in this browser context.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callKind === 'video',
      });
      localStreamRef.current = stream;
      privacyMonitor.setStateActivity('mic', true, 'Messenger', `Call with ${peerDisplayName}`);
      if (callKind === 'video') {
        privacyMonitor.setStateActivity('camera', true, 'Messenger', `Video call with ${peerDisplayName}`);
      }
      const callId = makeMessageId();
      const pc = createPeerConnection(peerUserId, callId, callKind);
      for (const track of stream.getTracks()) pc.addTrack(track, stream);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      setCall({
        phase: 'outgoing',
        callId,
        peerUserId,
        peerDisplayName,
        callKind,
        muted: false,
        cameraOff: callKind !== 'video',
      });
      realtimeClient.send({
        type: 'rtc:offer',
        targetUserId: peerUserId,
        callId,
        callKind,
        sdp: offer,
      });
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Microphone/camera permission denied.');
      cleanupMedia();
    }
  };

  const acceptIncomingCall = async () => {
    const incoming = callRef.current;
    if (!incoming || !incoming.offerSdp) return;
    setMediaError(null);
    if (privacyMonitor.isBlocked('mic')) {
      privacyMonitor.recordBlockedAttempt('mic', 'Messenger', 'Incoming call audio blocked by Security policy');
      setMediaError('Microphone access is blocked in Security settings.');
      return;
    }
    if (incoming.callKind === 'video' && privacyMonitor.isBlocked('camera')) {
      privacyMonitor.recordBlockedAttempt('camera', 'Messenger', 'Incoming video blocked by Security policy');
      setMediaError('Camera access is blocked in Security settings.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: incoming.callKind === 'video',
      });
      localStreamRef.current = stream;
      privacyMonitor.setStateActivity('mic', true, 'Messenger', `Call with ${incoming.peerDisplayName}`);
      if (incoming.callKind === 'video') {
        privacyMonitor.setStateActivity('camera', true, 'Messenger', `Video call with ${incoming.peerDisplayName}`);
      }
      const pc = createPeerConnection(incoming.peerUserId, incoming.callId, incoming.callKind);
      for (const track of stream.getTracks()) pc.addTrack(track, stream);
      await pc.setRemoteDescription(new RTCSessionDescription(incoming.offerSdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      setCall({
        ...incoming,
        phase: 'connected',
        startedAt: Date.now(),
        offerSdp: undefined,
      });
      realtimeClient.send({
        type: 'rtc:answer',
        targetUserId: incoming.peerUserId,
        callId: incoming.callId,
        callKind: incoming.callKind,
        sdp: answer,
      });
    } catch (err) {
      setMediaError(err instanceof Error ? err.message : 'Unable to start local media.');
      realtimeClient.send({
        type: 'rtc:reject',
        targetUserId: incoming.peerUserId,
        callId: incoming.callId,
      });
      cleanupMedia();
    }
  };

  const endCall = () => {
    const current = callRef.current;
    if (current) {
      realtimeClient.send({
        type: current.phase === 'incoming' ? 'rtc:reject' : 'rtc:hangup',
        targetUserId: current.peerUserId,
        callId: current.callId,
      });
    }
    cleanupMedia();
  };

  const toggleMute = () => {
    const stream = localStreamRef.current;
    if (!stream || !call) return;
    const nextMuted = !call.muted;
    for (const track of stream.getAudioTracks()) track.enabled = !nextMuted;
    privacyMonitor.setStateActivity('mic', !nextMuted, 'Messenger', nextMuted ? 'Muted' : `Call with ${call.peerDisplayName}`);
    setCall({ ...call, muted: nextMuted });
  };

  const toggleCamera = () => {
    const stream = localStreamRef.current;
    if (!stream || !call) return;
    const nextOff = !call.cameraOff;
    for (const track of stream.getVideoTracks()) track.enabled = !nextOff;
    privacyMonitor.setStateActivity('camera', !nextOff, 'Messenger', nextOff ? 'Camera off' : `Video call with ${call.peerDisplayName}`);
    setCall({ ...call, cameraOff: nextOff });
  };

  const rooms = useMemo(() => rt.channels.filter((c) => c.kind === 'room'), [rt.channels]);
  const dms = useMemo(() => rt.channels.filter((c) => c.kind === 'dm'), [rt.channels]);
  const activeChannel: CommChannelItem | undefined = rt.channels.find((c) => c.id === activeChannelId);
  const messages = rt.messages[activeChannelId] || [];
  const onlineIds = useMemo(() => new Set(rt.online.map((o) => o.userId)), [rt.online]);
  const typingEntry = rt.typing[activeChannelId];
  const showTyping =
    typingEntry && typingEntry.userId !== user.id && typingEntry.until > Date.now();

  const dmPeer = useMemo(() => {
    if (!activeChannel || activeChannel.kind !== 'dm') return null;
    const peerId = activeChannel.memberIds.find((id) => id !== user.id);
    if (!peerId) return null;
    return rt.directory.find((u) => u.id === peerId) || null;
  }, [activeChannel, rt.directory, user.id]);

  const handleSend = () => {
    const text = draft.trim();
    if (!text) return;
    const ok = realtimeClient.send({
      type: 'chat:send',
      id: makeMessageId(),
      channelId: activeChannelId,
      text,
    });
    if (ok) {
      setDraft('');
    } else {
      notify('Not connected to Messenger server.', 'warning', 'messenger');
    }
  };

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newRoomName.trim();
    if (!cleaned) return;
    realtimeClient.send({ type: 'chat:create-room', name: cleaned });
    setNewRoomName('');
    setCreatingRoom(false);
  };

  const handleOpenDm = (targetUserId: string) => {
    realtimeClient.send({ type: 'chat:open-dm', targetUserId });
    const sorted = [user.id, targetUserId].sort();
    setActiveChannelId(`dm:${sorted[0]}:${sorted[1]}`);
    if (isMobile) setSidebarOpen(false);
  };

  if (isStaticMode()) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-[var(--nos-muted)]">
        <WifiOff className="mb-2 h-7 w-7 opacity-60" />
        <p className="text-sm font-semibold text-[var(--nos-text)]">Messenger requires the live server</p>
        <p className="mt-1 max-w-xs">
          Realtime rooms, direct messages, presence, and audio/video calls are disabled in static preview mode.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 overflow-hidden text-xs">
      {(!isMobile || sidebarOpen) && (
        <aside className="flex min-h-0 w-52 shrink-0 flex-col border-r border-[var(--nos-border)] bg-black/15">
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--nos-border)] px-3 py-2.5">
            <span className="text-xs font-semibold">Messenger</span>
            <span
              className={`font-mono-tabular text-[10px] ${
                rt.status === 'connected'
                  ? 'text-emerald-400'
                  : rt.status === 'revoked'
                  ? 'text-red-400'
                  : 'text-amber-400'
              }`}
            >
              {rt.status}
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 space-y-4">
            <div>
              <div className="mb-1 flex items-center justify-between px-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
                  Rooms
                </span>
                <button
                  type="button"
                  onClick={() => setCreatingRoom((v) => !v)}
                  className="rounded p-0.5 text-[var(--nos-muted)] hover:bg-white/10 hover:text-[var(--nos-text)]"
                  title="Create room"
                  aria-label="Create room"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              {creatingRoom && (
                <form onSubmit={handleCreateRoom} className="mb-1.5 flex gap-1 px-1">
                  <input
                    type="text"
                    value={newRoomName}
                    onChange={(e) => setNewRoomName(e.target.value)}
                    placeholder="room-name"
                    className="nos-input py-1 text-[11px]"
                  />
                  <button type="submit" className="nos-btn nos-btn-primary px-2 py-1 text-[11px]">
                    Add
                  </button>
                </form>
              )}
              <div className="space-y-0.5">
                {rooms.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => {
                      setActiveChannelId(ch.id);
                      if (isMobile) setSidebarOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${
                      activeChannelId === ch.id
                        ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-text)] font-medium'
                        : 'text-[var(--nos-muted)] hover:bg-white/8 hover:text-[var(--nos-text)]'
                    }`}
                  >
                    <Hash className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="truncate">{ch.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {dms.length > 0 && (
              <div>
                <div className="mb-1 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
                  Direct Messages
                </div>
                <div className="space-y-0.5">
                  {dms.map((ch) => {
                    const peerId = ch.memberIds.find((id) => id !== user.id);
                    const peer = rt.directory.find((u) => u.id === peerId);
                    const isOnline = peerId ? onlineIds.has(peerId) : false;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setActiveChannelId(ch.id);
                          if (isMobile) setSidebarOpen(false);
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs ${
                          activeChannelId === ch.id
                            ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-text)] font-medium'
                            : 'text-[var(--nos-muted)] hover:bg-white/8 hover:text-[var(--nos-text)]'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            isOnline ? 'bg-emerald-400' : 'bg-white/20'
                          }`}
                        />
                        <span className="truncate">{peer?.displayName || ch.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div>
              <div className="mb-1 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
                People ({rt.online.length} online)
              </div>
              <div className="space-y-0.5">
                {rt.directory
                  .filter((u) => u.id !== user.id)
                  .map((u) => {
                    const isOnline = onlineIds.has(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => handleOpenDm(u.id)}
                        className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs text-[var(--nos-muted)] hover:bg-white/8 hover:text-[var(--nos-text)]"
                      >
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            isOnline ? 'bg-emerald-400' : 'bg-white/20'
                          }`}
                        />
                        <span className="truncate">{u.displayName}</span>
                      </button>
                    );
                  })}
                {rt.directory.filter((u) => u.id !== user.id).length === 0 && (
                  <p className="px-2 py-1 text-[10px] text-[var(--nos-muted)]">
                    Add more users in Settings to start direct messages or calls.
                  </p>
                )}
              </div>
            </div>
          </div>
        </aside>
      )}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--nos-border)] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            {isMobile && (
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className="nos-btn px-2 py-1 text-[11px]"
              >
                <MessageSquare className="h-3.5 w-3.5" />
              </button>
            )}
            {activeChannel?.kind === 'dm' ? (
              <User className="h-3.5 w-3.5 shrink-0 text-[var(--nos-muted)]" />
            ) : (
              <Hash className="h-3.5 w-3.5 shrink-0 text-[var(--nos-muted)]" />
            )}
            <span className="truncate text-xs font-semibold">
              {dmPeer ? dmPeer.displayName : activeChannel?.name || 'general'}
            </span>
          </div>

          {dmPeer && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={Boolean(call)}
                onClick={() => void startOutgoingCall(dmPeer.id, dmPeer.displayName, 'audio')}
                className="nos-btn px-2 py-1 text-[11px]"
                title="Start audio call"
              >
                <Phone className="h-3.5 w-3.5" /> Audio
              </button>
              <button
                type="button"
                disabled={Boolean(call)}
                onClick={() => void startOutgoingCall(dmPeer.id, dmPeer.displayName, 'video')}
                className="nos-btn nos-btn-primary px-2 py-1 text-[11px]"
                title="Start video call"
              >
                <Video className="h-3.5 w-3.5" /> Video
              </button>
            </div>
          )}
        </div>

        {mediaError && (
          <div className="shrink-0 border-b border-red-400/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
            {mediaError}
          </div>
        )}

        {call && (
          <div className="shrink-0 border-b border-[var(--nos-border)] bg-black/30 p-3">
            {call.phase === 'incoming' ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PhoneIncoming className="h-4 w-4 text-emerald-400" />
                  <span>
                    Incoming <strong>{call.callKind}</strong> call from <strong>{call.peerDisplayName}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={() => void acceptIncomingCall()} className="nos-btn nos-btn-primary px-2.5 py-1 text-[11px]">
                    <Phone className="h-3 w-3" /> Accept
                  </button>
                  <button type="button" onClick={endCall} className="nos-btn nos-btn-danger px-2.5 py-1 text-[11px]">
                    <PhoneOff className="h-3 w-3" /> Decline
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    <span className="font-medium">
                      {call.phase === 'outgoing' ? `Calling ${call.peerDisplayName}…` : call.peerDisplayName}
                    </span>
                    {call.phase === 'connected' && (
                      <span className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                        {formatDuration(callElapsed)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={toggleMute} className="nos-btn px-2 py-1 text-[11px]">
                      {call.muted ? <MicOff className="h-3.5 w-3.5 text-amber-400" /> : <Mic className="h-3.5 w-3.5" />}
                      {call.muted ? 'Unmute' : 'Mute'}
                    </button>
                    {call.callKind === 'video' && (
                      <button type="button" onClick={toggleCamera} className="nos-btn px-2 py-1 text-[11px]">
                        {call.cameraOff ? <VideoOff className="h-3.5 w-3.5 text-amber-400" /> : <Video className="h-3.5 w-3.5" />}
                        Camera
                      </button>
                    )}
                    <button type="button" onClick={endCall} className="nos-btn nos-btn-danger px-2.5 py-1 text-[11px]">
                      <PhoneOff className="h-3.5 w-3.5" /> End
                    </button>
                  </div>
                </div>
                {call.callKind === 'video' && (
                  <div className="grid grid-cols-2 gap-2">
                    <video
                      ref={remoteVideoRef}
                      autoPlay
                      playsInline
                      className="h-36 w-full rounded-xl border border-[var(--nos-border)] bg-black object-cover"
                    />
                    <video
                      ref={localVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="h-36 w-full rounded-xl border border-[var(--nos-border)] bg-black object-cover"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 space-y-2.5">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-[var(--nos-muted)]">
              <p className="text-xs font-medium text-[var(--nos-text)]">No messages yet</p>
              <p className="mt-1 text-[11px]">Say hello to start the conversation.</p>
            </div>
          ) : (
            messages.map((m) => {
              const mine = m.senderId === user.id;
              return (
                <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                  <div className="mb-0.5 flex items-center gap-1.5 text-[10px] text-[var(--nos-muted)]">
                    <span className="font-medium text-[var(--nos-text)]">{m.senderName}</span>
                    <span className="font-mono-tabular">
                      {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  <div
                    className={`max-w-[82%] whitespace-pre-wrap break-words rounded-2xl border px-3 py-1.5 text-xs ${
                      mine
                        ? 'border-[var(--nos-primary)]/40 bg-[var(--nos-primary)]/18 text-[var(--nos-text)]'
                        : 'border-[var(--nos-border)] bg-white/[0.04] text-[var(--nos-text)]'
                    }`}
                  >
                    {m.text}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--nos-border)] px-3 py-2">
          {showTyping && (
            <div className="mb-1 text-[10px] text-[var(--nos-muted)]">
              {typingEntry.displayName} is typing…
            </div>
          )}
          <div className="flex items-end gap-2">
            <textarea
              rows={1}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                const now = Date.now();
                if (now - typingSentRef.current > 2000) {
                  typingSentRef.current = now;
                  realtimeClient.send({ type: 'chat:typing', channelId: activeChannelId });
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={dmPeer ? `Message ${dmPeer.displayName}…` : `Message #${activeChannel?.name || 'general'}…`}
              className="nos-input min-h-[36px] flex-1 resize-none py-2 text-xs"
            />
            <button
              type="button"
              onClick={handleSend}
              disabled={!draft.trim() || rt.status !== 'connected'}
              className="nos-btn nos-btn-primary h-9 px-3 text-xs"
            >
              <Send className="h-3.5 w-3.5" /> Send
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MessengerApp;
