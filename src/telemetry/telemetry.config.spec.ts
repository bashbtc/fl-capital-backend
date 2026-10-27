import { loadTelemetryConfig, signalEndpoint } from './telemetry.config.js';

describe('loadTelemetryConfig', () => {
  it('is disabled by default and ignores stale exporter settings', () => {
    expect(
      loadTelemetryConfig({
        OTEL_EXPORTER_OTLP_ENDPOINT: 'invalid',
        OTEL_EXPORTER_OTLP_PROTOCOL: 'unsupported',
      }),
    ).toMatchObject({ enabled: false, exporterEndpoint: null });
  });

  it('validates and normalizes enabled telemetry', () => {
    const config = loadTelemetryConfig({
      OTEL_SDK_DISABLED: 'false',
      OTEL_SERVICE_NAME: 'flcapital-backend',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318',
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/protobuf',
      OTEL_METRIC_EXPORT_INTERVAL: '5000',
      OTEL_RESOURCE_ATTRIBUTES:
        'deployment.environment.name=test,service.version=1.2.3',
      OTEL_TRACES_SAMPLER: 'traceidratio',
      OTEL_TRACES_SAMPLER_ARG: '0.25',
      OTEL_PROPAGATORS: 'tracecontext,baggage,tracecontext',
      OTEL_LOG_LEVEL: 'debug',
    });
    expect(config).toMatchObject({
      enabled: true,
      exporterEndpoint: 'http://127.0.0.1:4318',
      metricExportIntervalMs: 5_000,
      serviceVersion: '1.2.3',
      deploymentEnvironment: 'test',
      samplerRatio: 0.25,
      propagators: ['tracecontext', 'baggage'],
    });
    expect(signalEndpoint(config.exporterEndpoint!, 'traces')).toBe(
      'http://127.0.0.1:4318/v1/traces',
    );
  });

  it.each([
    [{ OTEL_SDK_DISABLED: 'yes' }, 'OTEL_SDK_DISABLED'],
    [{ OTEL_SERVICE_NAME: 'not a valid service name' }, 'OTEL_SERVICE_NAME'],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_LOGS_EXPORTER: 'otlp',
      },
      'OTEL_LOGS_EXPORTER',
    ],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_LOGS_EXPORTER: 1,
      },
      'OTEL_LOGS_EXPORTER',
    ],
    [{ OTEL_SDK_DISABLED: 'false' }, 'OTEL_EXPORTER_OTLP_ENDPOINT'],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://user:password@localhost:4318',
      },
      'OTEL_EXPORTER_OTLP_ENDPOINT',
    ],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_METRIC_EXPORT_INTERVAL: '999',
      },
      'OTEL_METRIC_EXPORT_INTERVAL',
    ],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_TRACES_SAMPLER: 'traceidratio',
      },
      'OTEL_TRACES_SAMPLER_ARG',
    ],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_TRACES_SAMPLER_ARG: '1.1',
      },
      'OTEL_TRACES_SAMPLER_ARG',
    ],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_PROPAGATORS: 'tracecontext,unknown',
      },
      'OTEL_PROPAGATORS',
    ],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_RESOURCE_ATTRIBUTES: 'missing-value=',
      },
      'OTEL_RESOURCE_ATTRIBUTES',
    ],
    [
      {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
        OTEL_RESOURCE_ATTRIBUTES: ' =value',
      },
      'OTEL_RESOURCE_ATTRIBUTES',
    ],
  ])('rejects malformed telemetry %#', (environment, key) => {
    expect(() => loadTelemetryConfig(environment)).toThrow(key);
  });
});
