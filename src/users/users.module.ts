import { UserRepository } from './repository/user.repository.js';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PasswordHasherService } from '../auth/service/password-hasher.service.js';
import { RoleEntity } from './entity/role.entity.js';
import { UserEntity } from './entity/user.entity.js';
import { UsersService } from './service/users.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity, RoleEntity])],
  providers: [UsersService, PasswordHasherService, UserRepository],
  exports: [UsersService, PasswordHasherService],
})
export class UsersModule {}
