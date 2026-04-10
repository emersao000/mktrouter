// src/hooks/useWebSocket.js
import { useEffect, useRef, useState, useCallback } from 'react';
import { WS_URL } from '../api';

export function useWebSocket(onMessage) {
  const wsRef = useRef(null);
  const [status, setStatus] = useState('disconnected');
  const [reconnects, setReconnects] = useState(0);
  const timerRef = useRef(null);
  const mountedRef = useRef(true);

  const connect = useCallback(() => {
    if (!mountedRef.current) return;
    try {
      setStatus('connecting');
      const token = localStorage.getItem('mkt_token') || '';
      const sep = WS_URL.includes('?') ? '&' : '?';
      const ws = new WebSocket(`${WS_URL}${sep}token=${encodeURIComponent(token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current) return;
        setStatus('connected');
        setReconnects(0);
        // Heartbeat
        timerRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (e) => {
        if (!mountedRef.current) return;
        try {
          const msg = JSON.parse(e.data);
          if (msg.type !== 'pong') onMessage(msg);
        } catch (_) {}
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;
        setStatus('disconnected');
        clearInterval(timerRef.current);
        // Reconnect com backoff
        setReconnects(r => {
          const delay = Math.min(1000 * 2 ** r, 30000);
          setTimeout(() => { if (mountedRef.current) connect(); }, delay);
          return r + 1;
        });
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch (_) {
      setStatus('disconnected');
    }
  }, [onMessage]);

  useEffect(() => {
    mountedRef.current = true;
    connect();
    return () => {
      mountedRef.current = false;
      clearInterval(timerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, []);

  return { status, reconnects };
}
