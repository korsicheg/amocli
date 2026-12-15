import type { AccountConfig } from '../contracts/account.js';
import { ERROR_CODES, errorResult, type NormalizedError } from '../contracts/result.js';
import {
  errorCodeFromUnknown,
  transportResultError,
  unavailableResultError,
} from '../executor/errors.js';
import type {
  CustomWorkflowHandler,
  CustomWorkflowHandlers,
  ExecutorTransport,
  MutationFieldExtractor,
  MutationFieldExtractors,
} from '../executor/types.js';
import type { FilesServiceClient } from '../files/client/index.js';
import type { SafeHttpTransport } from '../transport/client.js';
import * as AmmaMutation from './amma/mutations/index.js';
import * as AmmaRead from './amma/reads/index.js';
import * as Calls from './communication/calls/index.js';
import * as ChatTemplatesMessages from './communication/chat-templates-messages/descriptor/index.js';
import * as Salesbot from './communication/salesbot/descriptor/index.js';
import * as SalesbotContinuation from './communication/salesbot/continuation/index.js';
import * as ShortLinks from './communication/short-links/index.js';
import * as Talks from './communication/talks/index.js';
import * as ContactChats from './contacts-companies/associations/contact-chats/index.js';
import * as EntityLinks from './contacts-companies/associations/entity-links/index.js';
import * as Companies from './contacts-companies/companies/index.js';
import * as Contacts from './contacts-companies/contacts/index.js';
import * as Catalogs from './catalogs/catalogs/index.js';
import * as CatalogElements from './catalogs/elements/index.js';
import * as ProductSettings from './catalogs/product-settings/index.js';
import * as CustomerCrud from './customers/crud/index.js';
import * as CustomerDiscovery from './customers/discovery/index.js';
import * as CustomerBonusPoints from './customers/bonus-points/index.js';
import * as CustomerTransactionsRead from './customers/transactions-read/index.js';
import * as CustomerTransactionsWrite from './customers/transactions-write/index.js';
import * as CustomerConfigModeSegments from './customer-config/mode-segments-read/index.js';
import * as CustomerSegmentsWrite from './customer-config/segments-write/index.js';
import * as CustomerStatusesRead from './customer-config/statuses-read/index.js';
import * as CustomerStatusesWrite from './customer-config/statuses-write/index.js';
import * as Events from './activity/events/index.js';
import * as EntityNotes from './activity/notes/by-entity-type/index.js';
import * as NoteByParent from './activity/notes/by-parent/index.js';
import * as NotePinActions from './activity/notes/pin-actions/index.js';
import * as Tasks from './activity/tasks/index.js';
import * as CoreRead from './core-read/index.js';
import * as EntityFilesRead from './files/entity-attachments/read/index.js';
import * as EntityFilesWrite from './files/entity-attachments/write/index.js';
import * as FilesLifecycle from './files/lifecycle/index.js';
import * as FilesMetadata from './files/metadata/index.js';
import * as LeadsBasic from './leads/basic/index.js';
import * as LeadsComplex from './leads/complex/index.js';
import * as UnsortedIntake from './leads/unsorted-intake/index.js';
import * as UnsortedResolution from './leads/unsorted-resolution/index.js';
import * as Currencies from './metadata/currencies/index.js';
import * as CustomFieldGroups from './metadata/custom-field-groups/index.js';
import * as CustomFields from './metadata/custom-fields/index.js';
import * as LossReasons from './metadata/loss-reasons/index.js';
import * as Pipelines from './metadata/pipelines/index.js';
import * as PipelineStatuses from './metadata/pipeline-statuses/index.js';
import * as Tags from './metadata/tags/index.js';
import * as RolesRead from './admin/roles-read/index.js';
import * as RolesWrite from './admin/roles-write/index.js';
import * as SourcesRead from './admin/sources-read/index.js';
import * as SourcesWrite from './admin/sources-write/index.js';
import * as UsersRead from './admin/users-read/index.js';
import * as UsersWrite from './admin/users-write/index.js';
import * as WebsiteButtons from './admin/website-buttons/index.js';
import * as Webhooks from './integrations/webhooks/index.js';
import * as Widgets from './integrations/widgets/index.js';
import * as EntitySubscribers from './integrations/entity-subscribers/index.js';
import { generatedRegistry } from '../registry/generated/registry.js';
import type { Registry } from '../registry/types.js';

export type FilesCompositionOptions = {
  readonly createClient?: (signal: AbortSignal) => Promise<FilesServiceClient>;
  readonly allowedLocalRoot?: string;
  readonly maxUploadBytes?: number;
  readonly maxPartSize?: number;
  readonly maxParts?: number;
};

export type OperationCompositionOptions = {
  readonly account?: AccountConfig;
  readonly files?: FilesCompositionOptions;
  readonly webhooks?: Webhooks.WebhookHandlerOptions;
  readonly shortLinks?: ShortLinks.ShortLinksHandlerOptions;
  readonly salesbotContinuation?: SalesbotContinuation.WidgetBotContinueHandlerOptions;
  readonly amma?: AmmaMutation.AmmaAgentsMutationHandlerOptions;
};

export type OperationComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers: Readonly<Record<string, CustomWorkflowHandler>>;
  readonly mutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>>;
};

type ModuleComposition = {
  readonly registry: Registry;
  readonly customWorkflowHandlers?: CustomWorkflowHandlers;
  readonly mutationFieldExtractors?: MutationFieldExtractors;
};

type OperationMap<T> = Readonly<Record<string, T>> | ReadonlyMap<string, T>;

type OperationModule = {
  readonly name: string;
  readonly operationIds: readonly string[];
  readonly dispatchableOperationIds: readonly string[];
  readonly composeRegistry: (registry: Registry) => Registry;
  readonly compose?: (
    registry: Registry,
    transport: ExecutorTransport,
    options: OperationCompositionOptions,
  ) => ModuleComposition;
};

function operationIds(definitions: Readonly<Record<string, unknown>>): readonly string[] {
  return Object.freeze(Object.keys(definitions).sort());
}

function module(
  name: string,
  definitions: Readonly<Record<string, unknown>>,
  composeRegistry: (registry: Registry) => Registry,
  compose?: OperationModule['compose'],
  dispatchableOperationIds = operationIds(definitions),
): OperationModule {
  return {
    name,
    operationIds: operationIds(definitions),
    dispatchableOperationIds: Object.freeze([...dispatchableOperationIds].sort()),
    composeRegistry,
    ...(compose === undefined ? {} : { compose }),
  };
}

const operationModules: readonly OperationModule[] = Object.freeze([
  module(
    'core-read',
    CoreRead.coreReadOperationDefinitions,
    CoreRead.composeCoreReadRegistry,
    (registry, transport) => CoreRead.composeCoreRead(registry, transport),
  ),
  module(
    'leads-basic',
    LeadsBasic.leadBasicOperationDefinitions,
    LeadsBasic.composeLeadBasicRegistry,
    (registry, transport) => LeadsBasic.composeLeadBasic(registry, transport),
  ),
  module(
    'leads-complex',
    LeadsComplex.leadComplexOperationDefinitions,
    LeadsComplex.composeLeadComplexRegistry,
    (registry, transport) => LeadsComplex.composeLeadComplex(registry, transport),
  ),
  module(
    'leads-unsorted-intake',
    UnsortedIntake.unsortedIntakeOperationDefinitions,
    UnsortedIntake.composeUnsortedIntakeRegistry,
    (registry, transport) => UnsortedIntake.composeUnsortedIntake(registry, transport),
  ),
  module(
    'leads-unsorted-resolution',
    UnsortedResolution.unsortedResolutionOperationDefinitions,
    UnsortedResolution.composeUnsortedResolutionRegistry,
    (registry, transport) => UnsortedResolution.composeUnsortedResolution(registry, transport),
  ),
  module(
    'contacts',
    Contacts.contactOperationDefinitions,
    Contacts.composeContactRegistry,
    (registry, transport) => Contacts.composeContacts(registry, transport),
  ),
  module(
    'companies',
    Companies.companyOperationDefinitions,
    Companies.composeCompanyRegistry,
    (registry, transport) => Companies.composeCompanies(registry, transport),
  ),
  module(
    'entity-links',
    EntityLinks.entityLinksOperationDefinitions,
    EntityLinks.composeEntityLinksRegistry,
    (registry, transport) => EntityLinks.composeEntityLinks(registry, transport),
  ),
  module(
    'contact-chats',
    ContactChats.contactChatsOperationDefinitions,
    ContactChats.composeContactChatsRegistry,
    (registry, transport) => ContactChats.composeContactChats(registry, transport),
  ),
  module(
    'tasks',
    Tasks.taskOperationDefinitions,
    Tasks.composeTaskRegistry,
    (registry, transport) => Tasks.composeTasks(registry, transport),
  ),
  module(
    'events',
    Events.eventOperationDefinitions,
    Events.composeEventRegistry,
    (registry, transport) => Events.composeEvents(registry, transport),
  ),
  module(
    'notes-by-parent',
    NoteByParent.noteByParentOperationDefinitions,
    NoteByParent.composeNoteByParentRegistry,
    (registry, transport) => NoteByParent.composeNoteByParent(registry, transport),
  ),
  module(
    'notes-by-entity-type',
    EntityNotes.entityNotesOperationDefinitions,
    EntityNotes.composeEntityNotesRegistry,
    (registry, transport) => EntityNotes.composeEntityNotes(registry, transport),
  ),
  module(
    'notes-pin-actions',
    NotePinActions.notePinActionOperationDefinitions,
    NotePinActions.composeNotePinActionsRegistry,
    (registry, transport) => NotePinActions.composeNotePinActions(registry, transport),
  ),
  module(
    'metadata-pipelines',
    Pipelines.pipelineOperationDefinitions,
    Pipelines.composePipelinesRegistry,
    (registry, transport) => Pipelines.composePipelines(registry, transport),
  ),
  module(
    'metadata-pipeline-statuses',
    PipelineStatuses.pipelineStatusesOperationDefinitions,
    PipelineStatuses.composePipelineStatusesRegistry,
    (registry, transport) => PipelineStatuses.composePipelineStatuses(registry, transport),
  ),
  module(
    'metadata-custom-fields',
    CustomFields.customFieldOperationDefinitions,
    CustomFields.composeCustomFieldsRegistry,
    (registry, transport) => CustomFields.composeCustomFields(registry, transport),
  ),
  module(
    'metadata-custom-field-groups',
    CustomFieldGroups.customFieldGroupOperationDefinitions,
    CustomFieldGroups.composeCustomFieldGroupsRegistry,
    (registry, transport) => CustomFieldGroups.composeCustomFieldGroups(registry, transport),
  ),
  module(
    'metadata-currencies',
    Currencies.currencyOperationDefinitions,
    Currencies.composeCurrenciesRegistry,
    (registry, transport) => Currencies.composeCurrencies(registry, transport),
  ),
  module(
    'metadata-tags',
    Tags.tagOperationDefinitions,
    Tags.composeTagsRegistry,
    (registry, transport) => Tags.composeTags(registry, transport),
  ),
  module(
    'metadata-loss-reasons',
    LossReasons.lossReasonOperationDefinitions,
    LossReasons.composeLossReasonsRegistry,
    (registry, transport) => LossReasons.composeLossReasons(registry, transport),
  ),
  module(
    'catalogs',
    Catalogs.catalogOperationDefinitions,
    Catalogs.composeCatalogRegistry,
    (registry, transport) => Catalogs.composeCatalogs(registry, transport),
  ),
  module(
    'catalog-elements',
    CatalogElements.catalogElementOperationDefinitions,
    CatalogElements.composeCatalogElementsRegistry,
    (registry, transport) => CatalogElements.composeCatalogElements(registry, transport),
  ),
  module(
    'product-settings',
    ProductSettings.productSettingsOperationDefinitions,
    ProductSettings.composeProductSettingsRegistry,
    undefined,
    [],
  ),
  module(
    'customers-discovery',
    CustomerDiscovery.customerOperationDefinitions,
    CustomerDiscovery.composeCustomerRegistry,
    (registry, transport) => CustomerDiscovery.composeCustomers(registry, transport),
  ),
  module(
    'customers-crud',
    CustomerCrud.customerCrudOperationDefinitions,
    CustomerCrud.composeCustomerCrudRegistry,
    (registry, transport) => CustomerCrud.composeCustomerCrud(registry, transport),
  ),
  module(
    'customer-transactions-read',
    CustomerTransactionsRead.customerTransactionsReadOperationDefinitions,
    CustomerTransactionsRead.composeCustomerTransactionsReadRegistry,
    (registry, transport) =>
      CustomerTransactionsRead.composeCustomerTransactionsRead(registry, transport),
  ),
  module(
    'customer-transactions-write',
    CustomerTransactionsWrite.customerTransactionsWriteOperationDefinitions,
    CustomerTransactionsWrite.composeCustomerTransactionsWriteRegistry,
    (registry, transport) =>
      CustomerTransactionsWrite.composeCustomerTransactionsWrite(registry, transport),
  ),
  module(
    'customer-bonus-points',
    CustomerBonusPoints.customerBonusPointsOperationDefinitions,
    CustomerBonusPoints.composeCustomerBonusPointsRegistry,
    (registry, transport) => CustomerBonusPoints.composeCustomerBonusPoints(registry, transport),
  ),
  module(
    'customer-config-mode-segments',
    CustomerConfigModeSegments.customerConfigModeSegmentsOperationDefinitions,
    CustomerConfigModeSegments.composeCustomerConfigModeSegmentsRegistry,
    (registry, transport) =>
      CustomerConfigModeSegments.composeCustomerConfigModeSegments(registry, transport),
  ),
  module(
    'customer-config-segments-write',
    CustomerSegmentsWrite.customerSegmentsWriteOperationDefinitions,
    CustomerSegmentsWrite.composeCustomerSegmentsWriteRegistry,
    (registry, transport) =>
      CustomerSegmentsWrite.composeCustomerSegmentsWrite(registry, transport),
  ),
  module(
    'customer-config-statuses-read',
    CustomerStatusesRead.customerStatusesReadOperationDefinitions,
    CustomerStatusesRead.composeCustomerStatusesReadRegistry,
    (registry, transport) => CustomerStatusesRead.composeCustomerStatusesRead(registry, transport),
  ),
  module(
    'customer-config-statuses-write',
    CustomerStatusesWrite.customerStatusesWriteOperationDefinitions,
    CustomerStatusesWrite.composeCustomerStatusesWriteRegistry,
    (registry, transport) =>
      CustomerStatusesWrite.composeCustomerStatusesWrite(registry, transport),
  ),
  module(
    'users-read',
    UsersRead.userOperationDefinitions,
    UsersRead.composeUsersReadRegistry,
    (registry, transport) => UsersRead.composeUsersRead(registry, transport),
  ),
  module(
    'users-write',
    UsersWrite.usersCreateOperationDefinitions,
    UsersWrite.composeUsersCreateRegistry,
    (registry, transport) => UsersWrite.composeUsersCreate(registry, transport),
  ),
  module(
    'roles-read',
    RolesRead.roleOperationDefinitions,
    RolesRead.composeRolesReadRegistry,
    (registry, transport) => RolesRead.composeRolesReadOperations(registry, transport),
  ),
  module(
    'roles-write',
    RolesWrite.rolesWriteOperationDefinitions,
    RolesWrite.composeRolesWriteRegistry,
    (registry, transport) => RolesWrite.composeRolesWrite(registry, transport),
  ),
  module(
    'sources-read',
    SourcesRead.sourceOperationDefinitions,
    SourcesRead.composeSourcesReadRegistry,
    (registry, transport) => SourcesRead.composeSourcesReadOperations(registry, transport),
  ),
  module(
    'sources-write',
    SourcesWrite.sourcesWriteOperationDefinitions,
    SourcesWrite.composeSourcesWriteRegistry,
    (registry, transport) => SourcesWrite.composeSourcesWrite(registry, transport),
  ),
  module(
    'website-buttons',
    WebsiteButtons.websiteButtonsOperationDefinitions,
    WebsiteButtons.composeWebsiteButtonsRegistry,
    (registry, transport) => WebsiteButtons.composeWebsiteButtons(registry, transport),
  ),
  module(
    'webhooks',
    Webhooks.webhookOperationDefinitions,
    Webhooks.composeWebhooksRegistry,
    (registry, transport, options) =>
      Webhooks.composeWebhooks(registry, transport, options.webhooks ?? {}),
  ),
  module(
    'widgets',
    Widgets.widgetOperationDefinitions,
    Widgets.composeWidgetsRegistry,
    (registry, transport) => Widgets.composeWidgets(registry, transport),
  ),
  module(
    'entity-subscribers',
    EntitySubscribers.entitySubscriberOperationDefinitions,
    EntitySubscribers.composeEntitySubscribersRegistry,
    undefined,
  ),
  module(
    'talks',
    Talks.talksOperationDefinitions,
    Talks.composeTalksRegistry,
    (registry, transport) => Talks.composeTalks(registry, transport),
  ),
  module(
    'salesbot-descriptor',
    Salesbot.salesbotOperationDefinitions,
    Salesbot.composeSalesbotRegistry,
    undefined,
  ),
  module(
    'salesbot-continuation',
    SalesbotContinuation.widgetBotContinueOperationDefinitions,
    SalesbotContinuation.composeWidgetBotContinueRegistry,
    (registry, transport, options) =>
      SalesbotContinuation.composeWidgetBotContinue(
        registry,
        transport,
        options.salesbotContinuation ?? {},
      ),
  ),
  module(
    'chat-templates-messages-descriptor',
    ChatTemplatesMessages.chatTemplatesMessagesOperationDefinitions,
    ChatTemplatesMessages.composeChatTemplatesMessagesRegistry,
    undefined,
  ),
  module(
    'calls',
    Calls.callsOperationDefinitions,
    Calls.composeCallsRegistry,
    (registry, transport) => Calls.composeCalls(registry, transport),
  ),
  module(
    'short-links',
    ShortLinks.shortLinksOperationDefinitions,
    ShortLinks.composeShortLinksRegistry,
    (registry, transport, options) =>
      ShortLinks.composeShortLinks(registry, transport, options.shortLinks ?? {}),
  ),
  module(
    'files-metadata',
    FilesMetadata.filesMetadataOperationDefinitions,
    FilesMetadata.composeFilesMetadataRegistry,
    (registry, transport, options) => composeFilesMetadataLazy(registry, transport, options),
  ),
  module(
    'files-lifecycle',
    FilesLifecycle.filesLifecycleOperationDefinitions,
    FilesLifecycle.composeFilesLifecycleRegistry,
    (registry, transport, options) => composeFilesLifecycleLazy(registry, transport, options),
  ),
  module(
    'entity-files-read',
    EntityFilesRead.entityFilesReadOperationDefinitions,
    EntityFilesRead.composeEntityFilesReadRegistry,
    (registry, transport, options) => composeEntityFilesReadLazy(registry, transport, options),
  ),
  module(
    'entity-files-write',
    EntityFilesWrite.entityFilesWriteOperationDefinitions,
    EntityFilesWrite.composeEntityFilesWriteRegistry,
    (registry, transport, options) => composeEntityFilesWriteLazy(registry, transport, options),
  ),
  module(
    'amma-reads',
    AmmaRead.ammaAgentsReadOperationDefinitions,
    AmmaRead.composeAmmaAgentsReadRegistry,
    (registry, transport) => AmmaRead.composeAmmaAgentsRead(registry, transport),
  ),
  module(
    'amma-mutations',
    AmmaMutation.ammaAgentsMutationOperationDefinitions,
    AmmaMutation.composeAmmaAgentsMutationRegistry,
    (registry, transport, options) =>
      AmmaMutation.composeAmmaAgentsMutation(registry, transport, options.amma ?? {}),
  ),
]);

class TrustedFilesRuntimeUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TrustedFilesRuntimeUnavailableError';
  }
}

function errorStatus(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const status = (value as Record<string, unknown>)['status'];
  return typeof status === 'number' && Number.isInteger(status) && status >= 0 && status <= 599
    ? status
    : undefined;
}

function lazyInitializationError(error: unknown, mutation: boolean): NormalizedError {
  if (error instanceof TrustedFilesRuntimeUnavailableError) {
    return unavailableResultError('trusted-files-runtime-unavailable');
  }
  const status = errorStatus(error);
  const code = errorCodeFromUnknown(error);
  if (code !== undefined) {
    return transportResultError(code, mutation, status, 'files-runtime-initialization-failure');
  }
  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return transportResultError(
      ERROR_CODES.TIMEOUT,
      mutation,
      status,
      'files-runtime-initialization-timeout',
    );
  }
  if (
    error instanceof Error &&
    (error as Error & { readonly code?: unknown }).code !== undefined &&
    ['EACCES', 'EPERM'].includes(String((error as Error & { readonly code?: unknown }).code))
  ) {
    return transportResultError(
      ERROR_CODES.VALIDATION_ERROR,
      mutation,
      status,
      'files-runtime-permission-denied',
    );
  }
  return transportResultError(
    ERROR_CODES.UPSTREAM_FAILURE,
    mutation,
    status,
    'files-runtime-initialization-failure',
  );
}

function lazyHandlers(
  operationIdsToWrap: readonly string[],
  initialize: (signal: AbortSignal) => Promise<Readonly<Record<string, CustomWorkflowHandler>>>,
  isMutation: (operationId: string) => boolean = () => false,
): Readonly<Record<string, CustomWorkflowHandler>> {
  let handlersPromise: Promise<Readonly<Record<string, CustomWorkflowHandler>>> | undefined;
  const handlers: Record<string, CustomWorkflowHandler> = {};
  for (const operationId of operationIdsToWrap) {
    handlers[operationId] = async (input) => {
      let initialized: Readonly<Record<string, CustomWorkflowHandler>>;
      try {
        handlersPromise ??= initialize(input.signal).catch((error: unknown) => {
          handlersPromise = undefined;
          throw error;
        });
        initialized = await handlersPromise;
      } catch (error) {
        return {
          result: errorResult(operationId, lazyInitializationError(error, isMutation(operationId))),
          dispatched: false,
        };
      }
      const handler = initialized[operationId];
      if (handler === undefined) throw new Error(`operation handler is missing: ${operationId}`);
      return handler(input);
    };
  }
  return Object.freeze(handlers);
}

function filesClientFactory(
  options: OperationCompositionOptions,
): ((signal: AbortSignal) => Promise<FilesServiceClient>) | undefined {
  const factory = options.files?.createClient;
  if (factory === undefined) return undefined;
  let clientPromise: Promise<FilesServiceClient> | undefined;
  return (signal) => {
    if (clientPromise !== undefined) return clientPromise;
    clientPromise = factory(signal).catch((error: unknown) => {
      clientPromise = undefined;
      throw error;
    });
    return clientPromise;
  };
}

function composeFilesMetadataLazy(
  registry: Registry,
  _transport: ExecutorTransport,
  options: OperationCompositionOptions,
): ModuleComposition {
  const composedRegistry = FilesMetadata.composeFilesMetadataRegistry(registry);
  const createClient = filesClientFactory(options);
  const mutationOperationIds = new Set(
    Object.keys(FilesMetadata.filesMetadataMutationFieldExtractors),
  );
  return {
    registry: composedRegistry,
    customWorkflowHandlers: lazyHandlers(
      operationIds(FilesMetadata.filesMetadataOperationDefinitions),
      async (signal) => {
        if (options.account === undefined || createClient === undefined) {
          throw new TrustedFilesRuntimeUnavailableError('Files runtime is not configured');
        }
        return FilesMetadata.createFilesMetadataWorkflowHandlers(
          await createClient(signal),
          options.account,
          composedRegistry,
        );
      },
      (operationId) => mutationOperationIds.has(operationId),
    ),
    mutationFieldExtractors: FilesMetadata.filesMetadataMutationFieldExtractors,
  };
}

function composeFilesLifecycleLazy(
  registry: Registry,
  _transport: ExecutorTransport,
  options: OperationCompositionOptions,
): ModuleComposition {
  const composedRegistry = FilesLifecycle.composeFilesLifecycleRegistry(registry);
  const createClient = filesClientFactory(options);
  const configuredFilesOptions = options.files;
  const allowedLocalRoot = configuredFilesOptions?.allowedLocalRoot;
  const maxUploadBytes = configuredFilesOptions?.maxUploadBytes;
  const maxPartSize = configuredFilesOptions?.maxPartSize;
  const maxParts = configuredFilesOptions?.maxParts;
  return {
    registry: composedRegistry,
    customWorkflowHandlers: lazyHandlers(
      operationIds(FilesLifecycle.filesLifecycleOperationDefinitions),
      async (signal) => {
        if (
          options.account === undefined ||
          createClient === undefined ||
          allowedLocalRoot === undefined
        ) {
          throw new TrustedFilesRuntimeUnavailableError(
            'Files lifecycle requires a trusted allowedLocalRoot',
          );
        }
        const lifecycleOptions: FilesLifecycle.FilesLifecycleHandlerOptions = {
          allowedLocalRoot,
          ...(maxUploadBytes === undefined ? {} : { maxUploadBytes }),
          ...(maxPartSize === undefined ? {} : { maxPartSize }),
          ...(maxParts === undefined ? {} : { maxParts }),
        };
        return FilesLifecycle.createFilesLifecycleWorkflowHandlers(
          await createClient(signal),
          options.account,
          composedRegistry,
          lifecycleOptions,
        );
      },
      () => true,
    ),
    mutationFieldExtractors: FilesLifecycle.filesLifecycleMutationFieldExtractors,
  };
}

function composeEntityFilesReadLazy(
  registry: Registry,
  transport: ExecutorTransport,
  options: OperationCompositionOptions,
): ModuleComposition {
  const composedRegistry = EntityFilesRead.composeEntityFilesReadRegistry(registry);
  return {
    registry: composedRegistry,
    customWorkflowHandlers: lazyHandlers(
      operationIds(EntityFilesRead.entityFilesReadOperationDefinitions),
      () => {
        if (options.account === undefined)
          throw new TrustedFilesRuntimeUnavailableError(
            'entity-files CRM runtime is not configured',
          );
        return Promise.resolve(
          EntityFilesRead.createEntityFilesReadWorkflowHandlers(
            transport as SafeHttpTransport,
            options.account,
            composedRegistry,
          ),
        );
      },
    ),
  };
}

function composeEntityFilesWriteLazy(
  registry: Registry,
  transport: ExecutorTransport,
  options: OperationCompositionOptions,
): ModuleComposition {
  const composedRegistry = EntityFilesWrite.composeEntityFilesWriteRegistry(registry);
  return {
    registry: composedRegistry,
    customWorkflowHandlers: lazyHandlers(
      operationIds(EntityFilesWrite.entityFilesWriteOperationDefinitions),
      () => {
        if (options.account === undefined)
          throw new TrustedFilesRuntimeUnavailableError(
            'entity-files CRM runtime is not configured',
          );
        return Promise.resolve(
          EntityFilesWrite.createEntityFilesWriteWorkflowHandlers(
            transport as SafeHttpTransport,
            options.account,
            composedRegistry,
          ),
        );
      },
      () => true,
    ),
    mutationFieldExtractors: EntityFilesWrite.entityFilesWriteMutationFieldExtractors,
  };
}

function prepareOfficialOverlayInputs(registry: Registry): Registry {
  const operations: Record<string, Registry['operations'][string]> = { ...registry.operations };
  for (const operationId of [
    AmmaMutation.ammaAgentsCreateId,
    AmmaMutation.ammaAgentsUpdateId,
    AmmaMutation.ammaAgentsDeleteId,
  ]) {
    const operation = operations[operationId];
    if (operation === undefined) continue;
    operations[operationId] = {
      ...operation,
      metadata: {
        ...operation.metadata,
        // The held Amma composer owns the route only after this legacy inventory label is reconciled.
        risk: {
          ...operation.metadata.risk,
          externalEffect: 'account-configuration-change',
          confirmation: 'required',
        },
      },
    };
  }
  return { ...registry, operations };
}

function applyOfficialOverlayEvidence(registry: Registry): Registry {
  const operations: Record<string, Registry['operations'][string]> = { ...registry.operations };
  for (const operationId of [
    AmmaMutation.ammaAgentsCreateId,
    AmmaMutation.ammaAgentsUpdateId,
    AmmaMutation.ammaAgentsDeleteId,
  ]) {
    const operation = operations[operationId];
    if (operation === undefined) continue;
    operations[operationId] = {
      ...operation,
      metadata: {
        ...operation.metadata,
        // Official Amma evidence supersedes the weak inventory risk label.
        risk: { ...operation.metadata.risk, externalEffect: 'may-contact-recipient' },
      },
    };
  }
  return { ...registry, operations };
}

function validateModulePlan(): void {
  const seen = new Set<string>();
  for (const current of operationModules) {
    for (const operationId of current.operationIds) {
      if (seen.has(operationId)) {
        throw new Error(`integrated operation modules contain duplicate operation ${operationId}`);
      }
      seen.add(operationId);
    }
  }
}

validateModulePlan();

export const INTEGRATED_OPERATION_MODULE_NAMES = Object.freeze(
  operationModules.map((current) => current.name),
);
export const INTEGRATED_OPERATION_IDS = Object.freeze(
  operationModules.flatMap((current) => current.operationIds),
);
export const INTEGRATED_DISPATCHABLE_OPERATION_IDS = Object.freeze(
  operationModules.flatMap((current) => current.dispatchableOperationIds),
);
export const integratedOperationModuleNames = INTEGRATED_OPERATION_MODULE_NAMES;
export const integratedOperationIds = INTEGRATED_OPERATION_IDS;
export const integratedDispatchableOperationIds = INTEGRATED_DISPATCHABLE_OPERATION_IDS;

function isOperationMap<T>(input: OperationMap<T>): input is ReadonlyMap<string, T> {
  return input instanceof Map;
}

function operationMapEntries<T>(input: OperationMap<T>): readonly (readonly [string, T])[] {
  if (isOperationMap(input)) {
    return [...input.entries()].sort(([left], [right]) => left.localeCompare(right));
  }
  return Object.keys(input)
    .sort()
    .map((operationId) => [operationId, input[operationId]!] as const);
}

function mergeOperationMap<T>(
  target: Record<string, T>,
  incoming: OperationMap<T> | undefined,
  kind: string,
  moduleName: string,
): void {
  if (incoming === undefined) return;
  for (const [operationId, value] of operationMapEntries(incoming)) {
    if (Object.hasOwn(target, operationId)) {
      throw new Error(`${kind} contain duplicate operation ${operationId} in ${moduleName}`);
    }
    if (value === undefined)
      throw new Error(`${kind} contain an undefined operation ${operationId}`);
    target[operationId] = value;
  }
}

function assertImplementedCoverage(
  registry: Registry,
  customWorkflowHandlers: Readonly<Record<string, CustomWorkflowHandler>>,
  mutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>>,
): void {
  for (const operation of Object.values(registry.operations)) {
    const operationId = operation.metadata.id;
    const implemented =
      operation.metadata.implementation === 'implemented' ||
      operation.metadata.implementation === 'custom-workflow';
    if (!implemented) continue;
    if (!Object.hasOwn(customWorkflowHandlers, operationId)) {
      throw new Error(`implemented operation is missing a custom workflow handler: ${operationId}`);
    }
    const mutation =
      operation.metadata.method !== 'GET' || operation.metadata.risk.effect !== 'read';
    if (mutation && !Object.hasOwn(mutationFieldExtractors, operationId)) {
      throw new Error(`implemented mutation is missing a field extractor: ${operationId}`);
    }
  }
}

function assertNoUnknownImplementations(
  registry: Registry,
  customWorkflowHandlers: Readonly<Record<string, CustomWorkflowHandler>>,
  mutationFieldExtractors: Readonly<Record<string, MutationFieldExtractor>>,
): void {
  for (const operationId of [
    ...Object.keys(customWorkflowHandlers),
    ...Object.keys(mutationFieldExtractors),
  ]) {
    if (!Object.hasOwn(registry.operations, operationId)) {
      throw new Error(`operation composition references an unknown operation: ${operationId}`);
    }
  }
}

export function composeOperationRegistry(registry: Registry = generatedRegistry): Registry {
  let composed = prepareOfficialOverlayInputs(registry);
  for (const current of operationModules) composed = current.composeRegistry(composed);
  return applyOfficialOverlayEvidence(composed);
}

export const composeIntegratedOperationRegistry = composeOperationRegistry;
export const composeAllOperationRegistry = composeOperationRegistry;
export const composeOperationsRegistry = composeOperationRegistry;

export function hasIntegratedOperationSurface(registry: Registry): boolean {
  return INTEGRATED_OPERATION_IDS.every((operationId) =>
    Object.hasOwn(registry.operations, operationId),
  );
}

export const isIntegratedOperationRegistry = hasIntegratedOperationSurface;

export function composeOperations(
  registry: Registry,
  transport: ExecutorTransport,
  options: OperationCompositionOptions = {},
): OperationComposition {
  let composed = prepareOfficialOverlayInputs(registry);
  const customWorkflowHandlers: Record<string, CustomWorkflowHandler> = {};
  const mutationFieldExtractors: Record<string, MutationFieldExtractor> = {};

  for (const current of operationModules) {
    const composition =
      current.compose === undefined
        ? { registry: current.composeRegistry(composed) }
        : current.compose(composed, transport, options);
    composed = composition.registry;
    mergeOperationMap(
      customWorkflowHandlers,
      composition.customWorkflowHandlers,
      'custom workflow handlers',
      current.name,
    );
    mergeOperationMap(
      mutationFieldExtractors,
      composition.mutationFieldExtractors,
      'mutation field extractors',
      current.name,
    );
  }

  assertNoUnknownImplementations(composed, customWorkflowHandlers, mutationFieldExtractors);
  assertImplementedCoverage(composed, customWorkflowHandlers, mutationFieldExtractors);
  composed = applyOfficialOverlayEvidence(composed);

  return Object.freeze({
    registry: composed,
    customWorkflowHandlers: Object.freeze(customWorkflowHandlers),
    mutationFieldExtractors: Object.freeze(mutationFieldExtractors),
  });
}

export const composeIntegratedOperations = composeOperations;
export const composeAllOperations = composeOperations;
