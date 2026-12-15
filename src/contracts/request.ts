import { z } from 'zod';
import {
  CallableHttpMethodSchema,
  OperationIdSchema,
  OperationPathSchema,
  operationIdentityFromId,
  type OperationId,
} from './operation.js';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };

const JsonPrimitiveSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);

export const JsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([JsonPrimitiveSchema, z.array(JsonValueSchema), z.record(z.string(), JsonValueSchema)]),
);

export const RequestArgumentSchema = z.union([JsonValueSchema, z.undefined()]);
export type RequestArgument = z.infer<typeof RequestArgumentSchema>;

export const RequestArgumentsSchema = z.record(z.string(), RequestArgumentSchema);
export type RequestArguments = z.infer<typeof RequestArgumentsSchema>;

export const RequestParameterLocationSchema = z.enum(['path', 'query', 'header', 'body']);
export type RequestParameterLocation = z.infer<typeof RequestParameterLocationSchema>;

export const RequestParameterSchema = z
  .object({
    name: z.string().min(1),
    location: RequestParameterLocationSchema,
    required: z.boolean(),
    repeated: z.boolean(),
    nullable: z.boolean(),
  })
  .strict();
export type RequestParameter = z.infer<typeof RequestParameterSchema>;

export const RequestBodyKindSchema = z.enum([
  'absent',
  'json',
  'urlencoded',
  'multipart',
  'binary',
]);
export type RequestBodyKind = z.infer<typeof RequestBodyKindSchema>;

export const FormValueSchema = z.union([z.string(), z.number().finite(), z.boolean(), z.null()]);
export type FormValue = z.infer<typeof FormValueSchema>;

export const UrlEncodedFieldSchema = z
  .object({
    name: z.string().min(1),
    value: FormValueSchema,
  })
  .strict();
export type UrlEncodedField = z.infer<typeof UrlEncodedFieldSchema>;

export const MultipartTextPartSchema = z
  .object({
    kind: z.literal('text'),
    name: z.string().min(1),
    value: FormValueSchema,
  })
  .strict();

export const MultipartFilePartSchema = z
  .object({
    kind: z.literal('file'),
    name: z.string().min(1),
    filename: z.string().min(1),
    mediaType: z.string().min(1),
    bytes: z.instanceof(Uint8Array),
  })
  .strict();

export const MultipartPartSchema = z.discriminatedUnion('kind', [
  MultipartTextPartSchema,
  MultipartFilePartSchema,
]);
export type MultipartPart = z.infer<typeof MultipartPartSchema>;

const AbsentBodySchema = z.object({ kind: z.literal('absent') }).strict();
const JsonBodySchema = z
  .object({
    kind: z.literal('json'),
    value: JsonValueSchema,
  })
  .strict();
const UrlEncodedBodySchema = z
  .object({
    kind: z.literal('urlencoded'),
    fields: z.array(UrlEncodedFieldSchema),
  })
  .strict();
const MultipartBodySchema = z
  .object({
    kind: z.literal('multipart'),
    parts: z.array(MultipartPartSchema),
  })
  .strict();
const BinaryBodySchema = z
  .object({
    kind: z.literal('binary'),
    bytes: z.instanceof(Uint8Array),
  })
  .strict();

export const RequestBodySchema = z.discriminatedUnion('kind', [
  AbsentBodySchema,
  JsonBodySchema,
  UrlEncodedBodySchema,
  MultipartBodySchema,
  BinaryBodySchema,
]);
export type RequestBody = z.infer<typeof RequestBodySchema>;

export const MediaTypeSchema = z.string().min(1).max(128);

export const RequestContentSchema = z
  .object({
    mediaType: MediaTypeSchema.optional(),
    body: RequestBodySchema,
  })
  .strict();
export type RequestContent = z.infer<typeof RequestContentSchema>;

export const RequestContractSchema = z
  .object({
    operationId: OperationIdSchema,
    method: CallableHttpMethodSchema,
    path: OperationPathSchema,
    parameters: z.array(RequestParameterSchema),
    content: RequestContentSchema,
  })
  .strict()
  .superRefine((contract, context) => {
    const identity = operationIdentityFromId(contract.operationId);
    if (identity.method !== contract.method) {
      context.addIssue({
        code: 'custom',
        path: ['method'],
        message: 'request method must match the operation identity',
      });
    }
    if (identity.path !== contract.path) {
      context.addIssue({
        code: 'custom',
        path: ['path'],
        message: 'request path must match the operation identity',
      });
    }
    if (contract.path.startsWith('@family/')) {
      context.addIssue({
        code: 'custom',
        path: ['path'],
        message: 'family coverage placeholders cannot be request contracts',
      });
    }
  });
export type RequestContract = z.infer<typeof RequestContractSchema>;

export function parseRequestArguments(input: unknown): RequestArguments {
  return RequestArgumentsSchema.parse(input);
}

export function hasRequestArgument(args: RequestArguments, name: string): boolean {
  return Object.hasOwn(args, name);
}

export function requestArgumentValue(args: RequestArguments, name: string): RequestArgument {
  return args[name];
}

export function requestOperationId(contract: RequestContract): OperationId {
  return contract.operationId;
}
