import { err, ok } from '@core/types';
import type { Result } from '@core/types';
import type { SpeechPort } from '@ports/index';

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult:
    ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type SpeechCtor = new () => BrowserSpeechRecognition;

function getSpeechCtor(): SpeechCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export class WebSpeechAdapter implements SpeechPort {
  private active: BrowserSpeechRecognition | null = null;

  isSupported(): boolean {
    return getSpeechCtor() !== null;
  }

  async startListening(
    locale: string,
    onText: (text: string, isFinal: boolean) => void,
    onEnd: () => void,
  ): Promise<Result<void>> {
    const Ctor = getSpeechCtor();
    if (!Ctor) {
      return err({ code: 'PARSE_ERROR', message: 'Voice input is not supported in this browser.' });
    }
    this.stopListening();
    try {
      const rec = new Ctor();
      rec.lang = locale;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        let transcript = '';
        let isFinal = false;
        for (let i = 0; i < event.results.length; i += 1) {
          const r = event.results[i];
          if (r) {
            transcript += r[0].transcript;
            isFinal = r.isFinal;
          }
        }
        onText(transcript.trim(), isFinal);
      };
      rec.onend = () => {
        this.active = null;
        onEnd();
      };
      this.active = rec;
      rec.start();
      return ok(undefined);
    } catch (cause) {
      this.active = null;
      return err({ code: 'PARSE_ERROR', message: 'Could not start microphone.', cause });
    }
  }

  stopListening(): void {
    if (this.active) {
      this.active.stop();
      this.active = null;
    }
  }
}
