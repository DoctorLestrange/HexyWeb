import { calculateBlobHash, formatHashError } from '../utils/hashEngine';
import { runArgon2id, runBcrypt } from '../utils/kdfEngine';
import type {
  AnyHashAlgorithm,
  StandardOrHmacAlgorithm,
  TextOnlyAlgorithm,
} from '../utils/hashUtils';

export interface HashWorkerStartMessage {
  type: 'start';
  jobId: number;
  file: Blob;
  algorithms: StandardOrHmacAlgorithm[];
  expectedHex: string | null;
  hmacKeyBytes?: Uint8Array | null;
}

export interface HashWorkerStartKdfMessage {
  type: 'start-kdf';
  jobId: number;
  algorithm: TextOnlyAlgorithm;
  text: string;
  salt: string;
  presetId: string;
  expectedPhc: string | null;
}

export interface HashWorkerCancelMessage {
  type: 'cancel';
  jobId: number;
}

export type HashWorkerInbound =
  | HashWorkerStartMessage
  | HashWorkerStartKdfMessage
  | HashWorkerCancelMessage;

export interface HashWorkerProgressEvent {
  type: 'progress';
  jobId: number;
  algorithm: AnyHashAlgorithm;
  percent: number;
  bytesRead: number;
  totalBytes: number;
}

export interface HashWorkerDoneEvent {
  type: 'done';
  jobId: number;
  matched: boolean;
  matchedAlgo: AnyHashAlgorithm | null;
  lastAlgo: AnyHashAlgorithm | null;
  displayHash: string;
}

export interface HashWorkerCancelledEvent {
  type: 'cancelled';
  jobId: number;
}

export interface HashWorkerErrorEvent {
  type: 'error';
  jobId: number;
  message: string;
}

export type HashWorkerOutbound =
  | HashWorkerProgressEvent
  | HashWorkerDoneEvent
  | HashWorkerCancelledEvent
  | HashWorkerErrorEvent;

let activeJobId = 0;
let cancelledJobId = -1;

self.onmessage = async (event: MessageEvent<HashWorkerInbound>) => {
  const msg = event.data;

  if (msg.type === 'cancel') {
    cancelledJobId = msg.jobId;
    return;
  }

  if (msg.type === 'start') {
    activeJobId = msg.jobId;
    const isCancelled = () => cancelledJobId === msg.jobId || activeJobId !== msg.jobId;

    try {
      let lastAlgo: StandardOrHmacAlgorithm | null = null;
      let lastHash = '';

      for (const algo of msg.algorithms) {
        if (isCancelled()) {
          self.postMessage({ type: 'cancelled', jobId: msg.jobId } satisfies HashWorkerCancelledEvent);
          return;
        }

        self.postMessage({
          type: 'progress',
          jobId: msg.jobId,
          algorithm: algo,
          percent: 0,
          bytesRead: 0,
          totalBytes: msg.file.size,
        } satisfies HashWorkerProgressEvent);

        const hashResult = await calculateBlobHash(
          msg.file,
          algo,
          isCancelled,
          (bytesRead, totalBytes, percent) => {
            if (!isCancelled()) {
              self.postMessage({
                type: 'progress',
                jobId: msg.jobId,
                algorithm: algo,
                percent,
                bytesRead,
                totalBytes,
              } satisfies HashWorkerProgressEvent);
            }
          },
          undefined,
          false,
          msg.hmacKeyBytes
        );

        if (isCancelled() || hashResult === null) {
          self.postMessage({ type: 'cancelled', jobId: msg.jobId } satisfies HashWorkerCancelledEvent);
          return;
        }

        lastAlgo = algo;
        lastHash = hashResult;

        if (msg.expectedHex && msg.expectedHex.toLowerCase() === hashResult.toLowerCase()) {
          self.postMessage({
            type: 'done',
            jobId: msg.jobId,
            matched: true,
            matchedAlgo: algo,
            lastAlgo: algo,
            displayHash: hashResult,
          } satisfies HashWorkerDoneEvent);
          return;
        }
      }

      self.postMessage({
        type: 'done',
        jobId: msg.jobId,
        matched: false,
        matchedAlgo: null,
        lastAlgo,
        displayHash: lastHash,
      } satisfies HashWorkerDoneEvent);
    } catch (err) {
      self.postMessage({
        type: 'error',
        jobId: msg.jobId,
        message: formatHashError(err),
      } satisfies HashWorkerErrorEvent);
    }
    return;
  }

  if (msg.type === 'start-kdf') {
    activeJobId = msg.jobId;
    const isCancelled = () => cancelledJobId === msg.jobId || activeJobId !== msg.jobId;

    try {
      self.postMessage({
        type: 'progress',
        jobId: msg.jobId,
        algorithm: msg.algorithm,
        percent: 0,
        bytesRead: 0,
        totalBytes: 100,
      } satisfies HashWorkerProgressEvent);

      const runner = msg.algorithm === 'ARGON2ID' ? runArgon2id : runBcrypt;
      const result = await runner(
        msg.text,
        {
          salt: msg.salt,
          presetId: msg.presetId,
          expectedPhc: msg.expectedPhc,
        },
        isCancelled,
        (percent) => {
          if (!isCancelled()) {
            self.postMessage({
              type: 'progress',
              jobId: msg.jobId,
              algorithm: msg.algorithm,
              percent,
              bytesRead: percent,
              totalBytes: 100,
            } satisfies HashWorkerProgressEvent);
          }
        }
      );

      if (isCancelled() || result === null) {
        self.postMessage({ type: 'cancelled', jobId: msg.jobId } satisfies HashWorkerCancelledEvent);
        return;
      }

      self.postMessage({
        type: 'done',
        jobId: msg.jobId,
        matched: result.matched,
        matchedAlgo: result.matched ? msg.algorithm : null,
        lastAlgo: msg.algorithm,
        displayHash: result.hash,
      } satisfies HashWorkerDoneEvent);
    } catch (err) {
      self.postMessage({
        type: 'error',
        jobId: msg.jobId,
        message: formatHashError(err),
      } satisfies HashWorkerErrorEvent);
    }
  }
};
