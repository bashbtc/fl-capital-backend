import 'dotenv/config';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  loadTelemetryConfig,
  signalEndpoint,
} from './telemetry/telemetry.config.js';

let telemetrySdk: NodeSDK | undefined;

export function startTelemetry(): void {
  const config = loadTelemetryConfig(process.env);
  if (!config.enabled) {
    return;
  }

  telemetrySdk = new NodeSDK({
    serviceName: config.serviceName,
    traceExporter: new OTLPTraceExporter({
      url: signalEndpoint(config.exporterEndpoint, 'traces'),
    }),
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({
        url: signalEndpoint(config.exporterEndpoint, 'metrics'),
      }),
      exportIntervalMillis: config.metricExportIntervalMs,
    }),
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': { enabled: false },
        '@opentelemetry/instrumentation-pg': {
          enhancedDatabaseReporting: false,
        },
      }),
    ],
  });

  telemetrySdk.start();
}

export async function stopTelemetry(): Promise<void> {
  await telemetrySdk?.shutdown();
  telemetrySdk = undefined;
}
