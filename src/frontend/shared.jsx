import React, { useCallback, useEffect, useState } from 'react';
import { Lozenge, SectionMessage, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

export const LEVEL = {
  act: { label: 'Needs an owner', appearance: 'removed', tone: 'color.background.danger' },
  watch: { label: 'Keep an eye on', appearance: 'moved', tone: 'color.background.warning' },
  fyi: { label: 'Can wait', appearance: 'default', tone: 'color.background.neutral' },
};

export function LevelLozenge({ level }) {
  const l = LEVEL[level] ?? LEVEL.fyi;
  return <Lozenge appearance={l.appearance}>{l.label}</Lozenge>;
}

/** Call a resolver that answers { ok, data } | { ok, error }. Throws the user-facing message. */
export async function call(name, payload) {
  let result;
  try {
    result = await invoke(name, payload);
  } catch (error) {
    throw new Error('The app could not be reached. Check your connection and try again.');
  }
  if (!result || result.ok !== true) throw new Error(result?.error ?? 'Something went wrong.');
  return result.data;
}

/** Load data from a resolver, with loading / error state and a reload function. */
export function useResolver(name, payload, { skip = false } = {}) {
  const key = JSON.stringify(payload ?? null);
  const [state, setState] = useState({ loading: !skip, data: null, error: null });
  const load = useCallback(async () => {
    if (skip) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await call(name, payload);
      setState({ loading: false, data, error: null });
    } catch (error) {
      setState({ loading: false, data: null, error: error.message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key, skip]);
  useEffect(() => {
    load();
  }, [load]);
  return { ...state, reload: load, setData: (data) => setState({ loading: false, data, error: null }) };
}

export function ErrorNote({ message }) {
  if (!message) return null;
  return (
    <SectionMessage appearance="error" title="That did not work">
      <Text>{message}</Text>
    </SectionMessage>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-08" -> "8 Dec". Days are calendar days; no time zone shifts them. */
export function dayLabel(day) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? ''));
  if (!match) return '';
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]}`;
}

export function todayPlus(days) {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + days)).toISOString().slice(0, 10);
}
