import React, { useEffect, useMemo, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DatePicker, EmptyState, Heading, Inline, Label, Link, Lozenge, SectionMessage, Select, Spinner, Stack,
  Tab, TabList, TabPanel, Tabs, Text, Textfield, UserPicker,
} from '@forge/react';
import { ErrorNote, LEVEL, LevelLozenge, call, dayLabel, todayPlus, useResolver } from './shared.jsx';

const NOBODY = { label: 'Nobody yet', value: '' };
const COLLAPSED = 6;

function Stat({ label, value, tone }) {
  return (
    <Box padding="space.150" backgroundColor={tone ?? 'color.background.neutral'}>
      <Stack space="space.050">
        <Heading size="large">{String(value)}</Heading>
        <Text size="small" color="color.text.subtle">{label}</Text>
      </Stack>
    </Box>
  );
}

function candidateLabel(c) {
  if (c.openWork === null || c.openWork === undefined) return c.name;
  return `${c.name} · ${c.openWork}${c.openWorkCapped ? '+' : ''} open`;
}

/** The choices for one item: the candidates, plus whoever a saved plan already names. */
function coverOptions(pack, item) {
  const options = pack.candidates.map((c) => ({ label: candidateLabel(c), value: c.id }));
  if (item?.cover && !options.some((o) => o.value === item.cover.id)) options.push({ label: item.cover.name, value: item.cover.id });
  return [NOBODY, ...options];
}

function Item({ pack, item, chosen, onChoose }) {
  const options = coverOptions(pack, item);
  const value = options.find((o) => o.value === chosen) ?? NOBODY;
  const isSuggestion = item.suggested && chosen === item.suggested.id;
  return (
    <Box padding="space.150" backgroundColor={(LEVEL[item.level] ?? LEVEL.fyi).tone}>
      <Stack space="space.100">
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <LevelLozenge level={item.level} />
          <Text weight="bold">
            {item.url ? <Link href={item.url} openNewTab>{item.kind === 'work' ? `${item.ref}: ${item.title}` : item.title}</Link> : item.title}
          </Text>
          <Text size="small" color="color.text.subtle">{item.status}</Text>
        </Inline>
        <Text>{item.reason}</Text>
        {item.needsCover ? (
          <Inline space="space.150" alignBlock="center" shouldWrap>
            <Box xcss={{ width: '280px' }}>
              <Select
                inputId={`cover-${item.ref}`}
                options={options}
                value={value}
                onChange={(o) => onChoose(item.ref, o?.value ?? '')}
                spacing="compact"
              />
            </Box>
            {isSuggestion && item.why.length ? (
              <Text size="small" color="color.text.subtle">Suggested: {item.why.join(' · ')}</Text>
            ) : null}
            {item.coverSource === 'plan' && chosen === item.cover?.id ? <Lozenge appearance="success">Confirmed</Lozenge> : null}
          </Inline>
        ) : null}
      </Stack>
    </Box>
  );
}

function Section({ pack, section, choices, onChoose, onChooseAll }) {
  const [open, setOpen] = useState(false);
  const shown = open ? section.items : section.items.slice(0, COLLAPSED);
  const needing = section.items.filter((i) => i.needsCover);
  const bulk = [{ label: `Set one cover for all ${needing.length}`, value: '' }, ...pack.candidates.map((c) => ({ label: candidateLabel(c), value: c.id }))];
  return (
    <Stack space="space.100">
      <Inline space="space.200" alignBlock="center" spread="space-between" shouldWrap>
        <Heading size="small">{section.title} ({section.items.length})</Heading>
        {needing.length > 2 && pack.candidates.length > 0 ? (
          <Box xcss={{ width: '280px' }}>
            <Select
              inputId={`bulk-${section.kind}`}
              options={bulk}
              value={bulk[0]}
              onChange={(o) => (o?.value ? onChooseAll(needing.map((i) => i.ref), o.value) : null)}
              spacing="compact"
            />
          </Box>
        ) : null}
      </Inline>
      {shown.map((item) => (
        <Item key={item.ref} pack={pack} item={item} chosen={choices[item.ref] ?? ''} onChoose={onChoose} />
      ))}
      {section.items.length > COLLAPSED ? (
        <Box>
          <Button appearance="subtle" spacing="compact" onClick={() => setOpen((v) => !v)}>
            {open ? 'Show fewer' : `Show all ${section.items.length}`}
          </Button>
        </Box>
      ) : null}
    </Stack>
  );
}

function Summary({ pack, confirmed, needCover }) {
  const { counts } = pack;
  const appearance = counts.act > 0 ? 'warning' : counts.total === 0 ? 'information' : 'success';
  return (
    <Stack space="space.200">
      <SectionMessage appearance={appearance} title={pack.headline}>
        <Text>
          {pack.person.name} is away {dayLabel(pack.window.from)} to {dayLabel(pack.window.to)} ({pack.window.days} {pack.window.days === 1 ? 'day' : 'days'}).
          You are shown only what you have permission to see.
        </Text>
      </SectionMessage>
      <Inline space="space.150" shouldWrap>
        <Stat label="Need an owner" value={counts.act} tone={counts.act ? 'color.background.danger' : undefined} />
        <Stat label="Keep an eye on" value={counts.watch} tone={counts.watch ? 'color.background.warning' : undefined} />
        <Stat label="Can wait" value={counts.fyi} />
        <Stat label="People waiting on a review" value={counts.waiting} tone={counts.waiting ? 'color.background.danger' : undefined} />
        <Stat label="Covers confirmed" value={`${confirmed} of ${needCover}`} tone={needCover > 0 && confirmed === needCover ? 'color.background.success' : undefined} />
      </Inline>
    </Stack>
  );
}

function CoverLoad({ pack, choices }) {
  const names = new Map(pack.candidates.map((c) => [c.id, c.name]));
  const totals = new Map();
  for (const section of pack.sections) {
    for (const item of section.items) {
      const id = choices[item.ref];
      if (!item.needsCover || !id) continue;
      totals.set(id, (totals.get(id) ?? 0) + 1);
      if (!names.has(id) && item.cover?.id === id) names.set(id, item.cover.name);
    }
  }
  if (totals.size === 0) return null;
  const rows = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  return (
    <Stack space="space.100">
      <Heading size="xsmall">Who picks up what</Heading>
      <Inline space="space.100" shouldWrap>
        {rows.map(([id, n]) => (
          <Lozenge key={id} appearance="new">{`${names.get(id) ?? 'Someone'}: ${n}`}</Lozenge>
        ))}
      </Inline>
    </Stack>
  );
}

function PlanBar({ pack, choices, onSaved }) {
  const candidates = [NOBODY, ...pack.candidates.map((c) => ({ label: candidateLabel(c), value: c.id }))];
  const [fallback, setFallback] = useState(pack.plan?.applies ? pack.plan.defaultCover?.id ?? '' : '');
  const [note, setNote] = useState(pack.plan?.applies ? pack.plan.note : '');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const person = (id) => {
    const c = pack.candidates.find((x) => x.id === id);
    if (c) return { id: c.id, name: c.name };
    for (const s of pack.sections) for (const i of s.items) if (i.cover?.id === id) return i.cover;
    return pack.plan?.defaultCover?.id === id ? pack.plan.defaultCover : null;
  };

  const save = async () => {
    setError(null);
    setBusy('save');
    try {
      const covers = {};
      for (const section of pack.sections) {
        for (const item of section.items) {
          const who = item.needsCover && choices[item.ref] ? person(choices[item.ref]) : null;
          if (who) covers[item.ref] = who;
        }
      }
      const next = await call('savePlan', {
        plan: { person: pack.person, from: pack.window.from, to: pack.window.to, defaultCover: fallback ? person(fallback) : null, covers, note },
      });
      onSaved(next);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setError(null);
    setBusy('remove');
    try {
      await call('removePlan', { personId: pack.person.id });
      onSaved(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Box padding="space.200" backgroundColor="color.background.neutral">
      <Stack space="space.150">
        <Heading size="small">Confirm the plan</Heading>
        <Text>
          Saving records the absence and who covers each item. From then on, every issue assigned to {pack.person.name} shows who to talk to instead,
          and the Rovo agent and MCP tools answer "who is covering this?".
        </Text>
        <Inline space="space.200" shouldWrap>
          <Stack space="space.050">
            <Label labelFor="fallback">Default cover for anything not listed</Label>
            <Box xcss={{ width: '280px' }}>
              <Select inputId="fallback" options={candidates} value={candidates.find((o) => o.value === fallback) ?? NOBODY} onChange={(o) => setFallback(o?.value ?? '')} />
            </Box>
          </Stack>
          <Stack space="space.050">
            <Label labelFor="note">Note for people who look for {pack.person.name}</Label>
            <Box xcss={{ width: '420px' }}>
              <Textfield id="note" defaultValue={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Back on the 22nd. For anything urgent, ask the cover." />
            </Box>
          </Stack>
        </Inline>
        <ErrorNote message={error} />
        <Inline space="space.100" alignBlock="center">
          <Button appearance="primary" onClick={save} isDisabled={busy !== null}>{busy === 'save' ? 'Saving…' : pack.plan?.applies ? 'Update plan' : 'Save plan'}</Button>
          {pack.plan ? <Button appearance="subtle" onClick={remove} isDisabled={busy !== null}>{busy === 'remove' ? 'Removing…' : 'Remove plan'}</Button> : null}
          {pack.plan?.applies && pack.plan.updatedBy ? (
            <Text size="small" color="color.text.subtle">Last saved by {pack.plan.updatedBy.name}</Text>
          ) : null}
          {pack.plan && !pack.plan.applies ? (
            <Text size="small" color="color.text.subtle">A plan is saved for {dayLabel(pack.plan.from)} to {dayLabel(pack.plan.to)}. Saving replaces it.</Text>
          ) : null}
        </Inline>
      </Stack>
    </Box>
  );
}

function Publish({ pack }) {
  const { loading, data, error } = useResolver('listSpaces');
  const [space, setSpace] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [actionError, setActionError] = useState(null);
  if (loading) return <Spinner label="Loading spaces" />;
  if (error) return <ErrorNote message={error} />;
  if (!data.available) {
    return (
      <SectionMessage appearance="information" title="Confluence is not available">
        <Text>Publishing needs Confluence on this site and permission to create pages.</Text>
      </SectionMessage>
    );
  }
  const options = data.spaces.map((s) => ({ label: `${s.name} (${s.key})`, value: s.id }));
  const publish = async () => {
    setActionError(null);
    setResult(null);
    setBusy(true);
    try {
      setResult(await call('publish', { personId: pack.person.id, from: pack.window.from, to: pack.window.to, spaceId: space.value }));
    } catch (e) {
      setActionError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack space="space.200">
      <Text>
        Publishes this handover as a Confluence page: who is covering, every item with what happens if nobody picks it up, and its cover.
        Save the plan first so covers are shown as confirmed.
      </Text>
      <Label labelFor="space">Space</Label>
      <Box xcss={{ width: '420px' }}><Select inputId="space" options={options} value={space} onChange={setSpace} placeholder="Choose a space" /></Box>
      <ErrorNote message={actionError} />
      {result ? (
        <SectionMessage appearance="success" title="Handover published">
          {result.url ? <Link href={result.url} openNewTab>{result.title}</Link> : <Text>{result.title}</Text>}
        </SectionMessage>
      ) : null}
      <Box><Button appearance="primary" onClick={publish} isDisabled={busy || !space}>{busy ? 'Publishing…' : 'Publish to Confluence'}</Button></Box>
    </Stack>
  );
}

function Away({ onOpen }) {
  const { loading, data, error } = useResolver('getPlans');
  if (loading) return <Spinner label="Loading plans" />;
  if (error) return <ErrorNote message={error} />;
  if (data.length === 0) {
    return <EmptyState header="Nobody has a handover planned" description="Plans saved on the Handover tab appear here for everyone." />;
  }
  return (
    <Stack space="space.100">
      {data.map((plan) => (
        <Box key={plan.person.id} padding="space.150" backgroundColor="color.background.neutral">
          <Inline space="space.150" alignBlock="center" spread="space-between" shouldWrap>
            <Stack space="space.050">
              <Inline space="space.100" alignBlock="center">
                <Lozenge appearance={plan.status === 'active' ? 'removed' : 'moved'} isBold>{plan.status === 'active' ? 'Away now' : 'Upcoming'}</Lozenge>
                <Text weight="bold">{plan.person.name}</Text>
                <Text>{dayLabel(plan.from)} to {dayLabel(plan.to)}</Text>
              </Inline>
              <Text size="small" color="color.text.subtle">
                {plan.defaultCover ? `Default cover: ${plan.defaultCover.name}` : 'No default cover'}
                {` · ${plan.itemsWithNamedCover} item${plan.itemsWithNamedCover === 1 ? '' : 's'} with a named cover`}
                {plan.note ? ` · ${plan.note}` : ''}
              </Text>
            </Stack>
            <Button spacing="compact" onClick={() => onOpen(plan)}>Open</Button>
          </Inline>
        </Box>
      ))}
    </Stack>
  );
}

function Footnotes({ pack }) {
  return (
    <Stack space="space.100">
      {pack.candidates.length === 0 && pack.counts.needCover > 0 ? (
        <SectionMessage appearance="information" title="No possible cover was found">
          <Text>
            Covers are suggested from the person's Atlassian teams and from people linked to their work.
            Add {pack.person.name} to a team in Atlassian Home, then build the handover again.
          </Text>
        </SectionMessage>
      ) : null}
      {pack.dataGaps.length ? (
        <SectionMessage appearance="warning" title="Not everything could be read">
          {pack.dataGaps.map((gap, i) => <Text key={i}>{gap}</Text>)}
        </SectionMessage>
      ) : null}
      <Text size="small" color="color.text.subtlest">
        Read from the Teamwork Graph: {pack.sources.map((s) => `${s.label.toLowerCase()} ${s.read ? s.count : 'unreadable'}`).join(' · ')}
      </Text>
    </Stack>
  );
}

function Pack({ pack, onReplace }) {
  const initial = useMemo(() => {
    const map = {};
    for (const section of pack.sections) for (const item of section.items) if (item.needsCover) map[item.ref] = item.cover?.id ?? '';
    return map;
  }, [pack]);
  const [choices, setChoices] = useState(initial);
  const [touched, setTouched] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const saved = (next) => {
    setJustSaved(Boolean(next));
    onReplace(next);
  };
  useEffect(() => {
    setChoices(initial);
    setTouched(false);
  }, [initial]);

  const choose = (ref, id) => {
    setChoices((c) => ({ ...c, [ref]: id }));
    setTouched(true);
  };
  const chooseAll = (refs, id) => {
    setChoices((c) => ({ ...c, ...Object.fromEntries(refs.map((ref) => [ref, id])) }));
    setTouched(true);
  };

  const needing = pack.sections.flatMap((s) => s.items).filter((i) => i.needsCover);
  const confirmed = touched ? 0 : needing.filter((i) => i.coverSource === 'plan').length;

  if (pack.counts.total === 0) {
    return (
      <Stack space="space.200">
        <Summary pack={pack} confirmed={0} needCover={0} />
        <Footnotes pack={pack} />
      </Stack>
    );
  }
  return (
    <Stack space="space.300">
      <Summary pack={pack} confirmed={confirmed} needCover={needing.length} />
      <CoverLoad pack={pack} choices={choices} />
      {pack.sections.map((section) => (
        <Section key={section.kind} pack={pack} section={section} choices={choices} onChoose={choose} onChooseAll={chooseAll} />
      ))}
      {justSaved && !touched ? (
        <SectionMessage appearance="success" title="Plan saved">
          <Text>Open any issue assigned to {pack.person.name} to see the cover in the Handover panel.</Text>
        </SectionMessage>
      ) : null}
      <PlanBar key={pack.generatedAt} pack={pack} choices={choices} onSaved={saved} />
      <Footnotes pack={pack} />
    </Stack>
  );
}

function Handover() {
  const me = useResolver('getMe');
  const [person, setPerson] = useState(null);
  const [from, setFrom] = useState(todayPlus(0));
  const [to, setTo] = useState(todayPlus(13));
  const [query, setQuery] = useState(null);
  const [tab, setTab] = useState(0);
  const [pickerKey, setPickerKey] = useState(0);
  const result = useResolver('getHandover', query, { skip: !query });

  // First visit: your own handover for the next two weeks.
  useEffect(() => {
    if (me.data && !query) setQuery({ personId: me.data.id, from, to });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me.data]);

  const build = () => setQuery({ personId: person?.id ?? me.data?.id, from, to, at: Date.now() });
  const open = (plan) => {
    setPerson(plan.person);
    setPickerKey((k) => k + 1);
    setFrom(plan.from);
    setTo(plan.to);
    setQuery({ personId: plan.person.id, from: plan.from, to: plan.to, at: Date.now() });
    setTab(0);
  };
  const replaced = (next) => (next ? result.setData(next) : result.reload());

  return (
    <Stack space="space.300">
      <Stack space="space.050">
        <Text color="color.text.subtle">
          Everything a person has in flight, what happens to it while they are away, and who should pick it up. Built from the Atlassian Teamwork Graph.
        </Text>
      </Stack>
      <Box padding="space.200" backgroundColor="color.background.neutral">
        <Inline space="space.200" alignBlock="end" shouldWrap>
          <Box xcss={{ width: '300px' }}>
            <UserPicker
              key={pickerKey}
              label="Who is going away?"
              name="person"
              placeholder={me.data ? `${me.data.name} (you)` : 'Search for a person'}
              defaultValue={person?.id}
              onChange={(user) => setPerson(user ? { id: user.id, name: user.name } : null)}
            />
          </Box>
          <Stack space="space.050">
            <Label labelFor="from">First day away</Label>
            <Box xcss={{ width: '170px' }}><DatePicker id="from" value={from} onChange={(value) => setFrom(value)} dateFormat="D MMM YYYY" /></Box>
          </Stack>
          <Stack space="space.050">
            <Label labelFor="to">Last day away</Label>
            <Box xcss={{ width: '170px' }}><DatePicker id="to" value={to} onChange={(value) => setTo(value)} dateFormat="D MMM YYYY" /></Box>
          </Stack>
          <Button appearance="primary" onClick={build} isDisabled={result.loading || !me.data}>{result.loading ? 'Reading the graph…' : 'Build handover'}</Button>
        </Inline>
      </Box>
      <ErrorNote message={me.error} />
      <Tabs id="handover-tabs" selected={tab} onChange={(index) => setTab(index)}>
        <TabList>
          <Tab>Handover</Tab>
          <Tab>Publish</Tab>
          <Tab>Who is away</Tab>
        </TabList>
        <TabPanel>
          <Box paddingBlockStart="space.200">
            {result.loading && !result.data ? <Spinner size="large" label="Reading the Teamwork Graph" /> : null}
            <ErrorNote message={result.error} />
            {result.data ? <Pack pack={result.data} onReplace={replaced} /> : null}
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlockStart="space.200">
            {result.data ? <Publish pack={result.data} /> : <Text>Build a handover first.</Text>}
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlockStart="space.200">
            {tab === 2 ? <Away onOpen={open} /> : null}
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Handover />
  </React.StrictMode>,
);
