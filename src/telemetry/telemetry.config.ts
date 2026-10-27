import type { EnvironmentSource } from '../config/configuration.types.js';
import {
  booleanValue,
  enumValue,
  integerValue,
  nullableString,
  stringValue,
} from '../config/environment-value.js';

const OTEL_PROTOCOLS = ['http/protobuf'] as const;
const OTEL_SAMPLERS = [
  'always_on',
  'always_off',
  'traceidratio',
  'parentbased_always_on',
  'parentbased_always_off',
  'parentbased_traceidratio',
] as const;
const OTEL_PROPAGATORS = ['tracecontext', 'baggage'] as const;
const OTEL_LOG_LEVELS = [
  'none',
  'error',
  'warn',
  'info',
  'debug',
  'verbose',
  'all',
] as const;

interface TelemetryCommonConfig {
  readonly serviceName: string;
  readonly serviceVersion: string | null;
  readonly deploymentEnvironment: string | null;
}

export type TelemetryConfig = TelemetryCommonConfig &
  (
    | {
        readonly enabled: false;
        readonly exporterEndpoint: null;
        readonly protocol: 'http/protobuf';
        readonly metricExportIntervalMs: 60_000;
        readonly sampler: 'parentbased_always_on';
        readonly samplerRatio: null;
        readonly propagators: readonly ['tracecontext', 'baggage'];
        readonly logLevel: 'info';
      }
    | {
        readonly enabled: true;
        readonly exporterEndpoint: string;
        readonly protocol: (typeof OTEL_PROTOCOLS)[number];
        readonly metricExportIntervalMs: number;
        readonly sampler: (typeof OTEL_SAMPLERS)[number];
        readonly samplerRatio: number | null;
        readonly propagators: readonly (typeof OTEL_PROPAGATORS)[number][];
        readonly logLevel: (typeof OTEL_LOG_LEVELS)[number];
      }
  );

export function loadTelemetryConfig(
  environment: EnvironmentSource,
): TelemetryConfig {
  const enabled = !booleanValue(environment, 'OTEL_SDK_DISABLED', true);
  const serviceName = stringValue(
    environment,
    'OTEL_SERVICE_NAME',
    'flcapital-backend',
  );
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(serviceName)) {
    throw new Error(
      'OTEL_SERVICE_NAME must contain 1-128 letters, digits, dots, underscores, or hyphens',
    );
  }
  const attributes = resourceAttributes(environment);
  const common = {
    serviceName,
    serviceVersion: attributes.get('service.version') ?? null,
    deploymentEnvironment:
      attributes.get('deployment.environment.name') ?? null,
  };
  if (!enabled) {
    return Object.freeze({
      ...common,
      enabled: false,
      exporterEndpoint: null,
      protocol: 'http/protobuf' as const,
      metricExportIntervalMs: 60_000,
      sampler: 'parentbased_always_on' as const,
      samplerRatio: null,
      propagators: Object.freeze(['tracecontext', 'baggage'] as const),
      logLevel: 'info' as const,
    });
  }

  const exporterEndpoint = telemetryEndpoint(environment);
  const sampler = enumValue(
    environment,
    'OTEL_TRACES_SAMPLER',
    OTEL_SAMPLERS,
    'parentbased_always_on',
  );
  const samplerRatio = optionalRatio(environment, 'OTEL_TRACES_SAMPLER_ARG');
  if (sampler.endsWith('traceidratio') && samplerRatio === null) {
    throw new Error(
      'OTEL_TRACES_SAMPLER_ARG is required for ratio-based sampling',
    );
  }
  const logsExporter = nullableString(environment, 'OTEL_LOGS_EXPORTER');
  if (logsExporter !== null && logsExporter !== 'none') {
    throw new Error('OTEL_LOGS_EXPORTER must be none');
  }

  return Object.freeze({
    ...common,
    enabled: true,
    exporterEndpoint,
    protocol: enumValue(
      environment,
      'OTEL_EXPORTER_OTLP_PROTOCOL',
      OTEL_PROTOCOLS,
      'http/protobuf',
    ),
    metricExportIntervalMs: integerValue(
      environment,
      'OTEL_METRIC_EXPORT_INTERVAL',
      60_000,
      1_000,
      3_600_000,
    ),
    sampler,
    samplerRatio,
    propagators: parsePropagators(environment),
    logLevel: enumValue(environment, 'OTEL_LOG_LEVEL', OTEL_LOG_LEVELS, 'info'),
  });
}

export function signalEndpoint(
  endpoint: string,
  signal: 'traces' | 'metrics',
): string {
  const base = endpoint.endsWith('/') ? endpoint : `${endpoint}/`;
  return new URL(`v1/${signal}`, base).toString();
}

function telemetryEndpoint(environment: EnvironmentSource): string {
  const value = nullableString(environment, 'OTEL_EXPORTER_OTLP_ENDPOINT');
  if (value === null) {
    throw new Error(
      'OTEL_EXPORTER_OTLP_ENDPOINT is required when telemetry is enabled',
    );
  }
  try {
    const endpoint = new URL(value);
    if (
      !['http:', 'https:'].includes(endpoint.protocol) ||
      endpoint.username !== '' ||
      endpoint.password !== '' ||
      endpoint.hash !== '' ||
      endpoint.search !== ''
    ) {
      throw new Error('invalid endpoint');
    }
    return endpoint.toString().replace(/\/$/, '');
  } catch {
    throw new Error(
      'OTEL_EXPORTER_OTLP_ENDPOINT must be an HTTP(S) URL without credentials',
    );
  }
}

function optionalRatio(
  environment: EnvironmentSource,
  key: string,
): number | null {
  const value = nullableString(environment, key);
  if (value === null) {
    return null;
  }
  if (!/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(value)) {
    throw new Error(`${key} must be a number between 0 and 1`);
  }
  const ratio = Number(value);
  if (ratio < 0 || ratio > 1) {
    throw new Error(`${key} must be a number between 0 and 1`);
  }
  return ratio;
}

function parsePropagators(
  environment: EnvironmentSource,
): readonly (typeof OTEL_PROPAGATORS)[number][] {
  const raw = nullableString(environment, 'OTEL_PROPAGATORS');
  if (raw === null) {
    return Object.freeze(['tracecontext', 'baggage']);
  }
  const values = [...new Set(raw.split(',').map((value) => value.trim()))];
  if (
    values.some(
      (value) =>
        !OTEL_PROPAGATORS.includes(value as (typeof OTEL_PROPAGATORS)[number]),
    )
  ) {
    throw new Error(
      `OTEL_PROPAGATORS must contain only: ${OTEL_PROPAGATORS.join(', ')}`,
    );
  }
  return Object.freeze(values as (typeof OTEL_PROPAGATORS)[number][]);
}

function resourceAttributes(
  environment: EnvironmentSource,
): Map<string, string> {
  const raw = nullableString(environment, 'OTEL_RESOURCE_ATTRIBUTES');
  const attributes = new Map<string, string>();
  if (raw === null) {
    return attributes;
  }
  for (const entry of raw.split(',')) {
    const separator = entry.indexOf('=');
    if (separator < 1 || separator === entry.length - 1) {
      throw new Error('OTEL_RESOURCE_ATTRIBUTES contains an invalid entry');
    }
    const key = entry.slice(0, separator).trim();
    const value = entry.slice(separator + 1).trim();
    if (key === '' || value === '') {
      throw new Error('OTEL_RESOURCE_ATTRIBUTES contains an invalid entry');
    }
    attributes.set(key, value);
  }
  return attributes;
}
