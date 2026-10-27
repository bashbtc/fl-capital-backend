import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants.js';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';

const CAN_METADATA = 'authorization:can';
const CAN_ANYONE_METADATA = 'authorization:can-anyone';
const AUTHENTICATION_PUBLIC = Symbol.for('@nestjs/authentication:public');

@Injectable()
export class AccessDeclarationValidator implements OnApplicationBootstrap {
  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
  ) {}

  onApplicationBootstrap(): void {
    for (const controller of this.discovery.getControllers()) {
      const type = controller.metatype;
      if (!type) {
        continue;
      }
      const prototype = type.prototype as Record<string, unknown>;
      for (const methodName of this.scanner.getAllMethodNames(prototype)) {
        const handler = prototype[methodName];
        if (
          typeof handler !== 'function' ||
          !Reflect.hasMetadata(METHOD_METADATA, handler)
        ) {
          continue;
        }
        if (!this.hasAccessDeclaration(type, handler)) {
          throw new Error(
            `Missing access declaration: ${type.name}.${methodName}`,
          );
        }
      }
    }
  }

  private hasAccessDeclaration(type: Function, handler: Function): boolean {
    const methodRequirements = this.requirements(handler);
    const methodOpen =
      Reflect.getMetadata(CAN_ANYONE_METADATA, handler) === true ||
      Reflect.getMetadata(AUTHENTICATION_PUBLIC, handler) === true;
    if (methodRequirements.length > 0 || methodOpen) {
      return true;
    }

    const methodAuthentication = Reflect.getMetadata(
      AUTHENTICATION_PUBLIC,
      handler,
    ) as boolean | undefined;
    if (methodAuthentication === false) {
      return this.requirements(type).length > 0;
    }

    return (
      this.requirements(type).length > 0 ||
      Reflect.getMetadata(CAN_ANYONE_METADATA, type) === true ||
      Reflect.getMetadata(AUTHENTICATION_PUBLIC, type) === true
    );
  }

  private requirements(host: object): unknown[] {
    const value = Reflect.getMetadata(CAN_METADATA, host) as
      unknown[] | undefined;
    return Array.isArray(value) ? value : [];
  }
}
