import type { JSX } from 'react';
import { useCore } from '../core/CoreContext';
import { Conversation } from './Conversation';
import { conversationOf } from './conversation';
import { CortexField } from './CortexField';
import './agent.css';

/** The start page: the living core, the experts around it, and the conversation. Nothing else. */
export function HomeView(): JSX.Element {
  const { snapshot, experts, events, settings, error } = useCore();
  return (
    // The core makes room as soon as there is something to read.
    <div className="home" data-talk={conversationOf(events).length > 0 ? '' : undefined}>
      <h1 className="sr-only">Home</h1>
      {settings?.paused && settings.pausedReason && (
        <p className="ag-banner" role="status">
          <strong>Stopped.</strong> {settings.pausedReason}
        </p>
      )}
      {error && (
        <p className="ag-banner ag-banner-error" role="alert">
          {error}
        </p>
      )}
      <CortexField snapshot={snapshot} experts={experts ?? []} />
      <Conversation events={events} />
    </div>
  );
}
