export type VoiceCommand = 'stop' | 'pause-autopilot' | 'mute';

function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMMANDS: Record<string, VoiceCommand> = {
  stop: 'stop',
  stopp: 'stop',
  halt: 'stop',
  'stop it': 'stop',
  'stop the agent': 'stop',
  'stopp den agenten': 'stop',
  'pause autopilot': 'pause-autopilot',
  'pause the autopilot': 'pause-autopilot',
  'autopilot pausieren': 'pause-autopilot',
  'pausiere den autopiloten': 'pause-autopilot',
  mute: 'mute',
  'be quiet': 'mute',
  stumm: 'mute',
  'sei still': 'mute',
};

/**
 * A spoken command is only recognised when the whole utterance is the command,
 * so a sentence that merely contains "stop" is sent to the assistant as text.
 */
export function interpretTranscript(text: string): VoiceCommand | null {
  return COMMANDS[normalise(text)] ?? null;
}
