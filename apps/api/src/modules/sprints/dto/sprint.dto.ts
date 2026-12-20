import {
  CompleteSprintRequest,
  CreateSprintRequest,
  isDateOnly,
  SPRINT_GOAL_MAX_LENGTH,
  SPRINT_NAME_MAX_LENGTH,
  StartSprintRequest,
  UpdateSprintRequest,
} from '@teamflow/shared';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Validate,
  ValidateIf,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** `YYYY-MM-DD` and a real calendar date (class-validator's IsISO8601 allows times). */
@ValidatorConstraint({ name: 'dateOnly' })
class DateOnlyConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    return typeof value === 'string' && isDateOnly(value);
  }
  defaultMessage(): string {
    return '$property must be a date in YYYY-MM-DD format';
  }
}

export class CreateSprintDto implements CreateSprintRequest {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SPRINT_NAME_MAX_LENGTH)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SPRINT_GOAL_MAX_LENGTH)
  goal?: string | null;

  @IsOptional()
  @Validate(DateOnlyConstraint)
  startDate?: string | null;

  @IsOptional()
  @Validate(DateOnlyConstraint)
  endDate?: string | null;
}

export class UpdateSprintDto implements UpdateSprintRequest {
  // Absent is fine, null is not: a sprint always has a name.
  @ValidateIf((dto: UpdateSprintDto) => dto.name !== undefined)
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(SPRINT_NAME_MAX_LENGTH)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(SPRINT_GOAL_MAX_LENGTH)
  goal?: string | null;

  @IsOptional()
  @Validate(DateOnlyConstraint)
  startDate?: string | null;

  @IsOptional()
  @Validate(DateOnlyConstraint)
  endDate?: string | null;
}

export class StartSprintDto implements StartSprintRequest {
  @Validate(DateOnlyConstraint)
  startDate!: string;

  @Validate(DateOnlyConstraint)
  endDate!: string;

  @IsOptional()
  @IsString()
  @MaxLength(SPRINT_GOAL_MAX_LENGTH)
  goal?: string | null;
}

export class CompleteSprintDto implements CompleteSprintRequest {
  /** null = backlog. ValidateIf so an explicit null passes but a missing key does not. */
  @ValidateIf((dto: CompleteSprintDto) => dto.moveOpenTasksTo !== null)
  @IsUUID()
  moveOpenTasksTo!: string | null;
}
