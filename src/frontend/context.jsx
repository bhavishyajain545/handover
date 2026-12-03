import React from 'react';
import ForgeReconciler, { Inline, Lozenge, Stack, Text } from '@forge/react';
import { dayLabel, useResolver } from './shared.jsx';

/**
 * Shown on every issue. Answers one question for whoever opens the issue:
 * is the assignee away, and if so, who do I talk to instead?
 */
function IssueCover() {
  const { loading, data, error } = useResolver('getIssueCover');
  if (loading) return <Text color="color.text.subtle">Checking for a handover…</Text>;
  if (error) return <Text color="color.text.subtle">{error}</Text>;
  if (data.status === 'unassigned') return <Text color="color.text.subtle">Nobody is assigned, so there is nothing to hand over.</Text>;
  if (data.status === 'none') {
    return <Text color="color.text.subtle">No handover is planned for {data.assignee.name}. Plan one from Apps, then Handover.</Text>;
  }
  const away = data.status === 'active';
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Lozenge appearance={away ? 'removed' : 'moved'} isBold>{away ? 'Assignee away' : 'Away soon'}</Lozenge>
        <Text>{data.assignee.name}: {dayLabel(data.from)} to {dayLabel(data.to)}</Text>
      </Inline>
      {data.cover ? (
        <Stack space="space.025">
          <Text weight="bold">Cover: {data.cover.name}</Text>
          <Text size="small" color="color.text.subtle">{data.coverIsNamedForThisIssue ? 'Named for this issue in the handover plan' : 'Default cover in the handover plan'}</Text>
        </Stack>
      ) : (
        <Text weight="bold" color="color.text.danger">Nobody is named to cover this issue.</Text>
      )}
      {data.note ? <Text size="small" color="color.text.subtle">{data.note}</Text> : null}
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <IssueCover />
  </React.StrictMode>,
);
