export const leadBasicOverlayProjection = {
  schema_version: 1,
  operations: {
    '["amocrm","crm","POST","/api/v4/leads"]': {
      requestBodySchema: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        items: {
          type: 'object',
          properties: {
            _embedded: {
              type: 'object',
              properties: {
                tags: {
                  anyOf: [
                    {
                      type: 'array',
                      maxItems: 50,
                      items: {
                        type: 'object',
                        properties: {
                          color: {
                            type: 'string',
                            minLength: 1,
                          },
                          id: {
                            type: 'integer',
                            format: 'int64',
                            minimum: 1,
                            maximum: 9007199254740991,
                          },
                          name: {
                            type: 'string',
                            minLength: 1,
                          },
                        },
                        required: [],
                        additionalProperties: false,
                      },
                    },
                    {
                      type: 'null',
                    },
                  ],
                },
                contacts: {
                  type: 'array',
                  maxItems: 50,
                  items: {
                    type: 'object',
                    properties: {
                      id: {
                        type: 'integer',
                        format: 'int64',
                        minimum: 1,
                        maximum: 9007199254740991,
                      },
                      name: {
                        type: 'string',
                      },
                      first_name: {
                        type: 'string',
                      },
                      last_name: {
                        type: 'string',
                      },
                      custom_fields_values: {
                        type: 'array',
                        maxItems: 50,
                        items: {
                          type: 'object',
                          properties: {
                            field_code: {
                              type: 'string',
                              minLength: 1,
                            },
                            field_id: {
                              type: 'integer',
                              format: 'int64',
                              minimum: 1,
                              maximum: 9007199254740991,
                            },
                            values: {
                              type: 'array',
                              maxItems: 50,
                              items: {
                                type: 'object',
                                properties: {
                                  enum_code: {
                                    type: 'string',
                                    minLength: 1,
                                  },
                                  enum_id: {
                                    type: 'integer',
                                    format: 'int64',
                                    minimum: 1,
                                    maximum: 9007199254740991,
                                  },
                                  value: {
                                    anyOf: [
                                      {
                                        anyOf: [
                                          {
                                            type: 'string',
                                          },
                                          {
                                            type: 'integer',
                                            minimum: -9007199254740991,
                                            maximum: 9007199254740991,
                                          },
                                          {
                                            type: 'boolean',
                                          },
                                          {
                                            type: 'null',
                                          },
                                        ],
                                      },
                                      {
                                        type: 'object',
                                        properties: {
                                          address: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          address_line_1: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          address_line_2: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bank_account_number: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bank_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bin: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bonus_points_per_purchase: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          catalog_element_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          catalog_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          city: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          country: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          description: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          director: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          discount: {
                                            type: 'object',
                                            properties: {
                                              type: {
                                                anyOf: [
                                                  {
                                                    enum: ['amount', 'percentage'],
                                                    type: 'string',
                                                  },
                                                  {
                                                    type: 'null',
                                                  },
                                                ],
                                              },
                                              value: {
                                                anyOf: [
                                                  {
                                                    type: 'number',
                                                    minimum: -9007199254740991,
                                                    maximum: 9007199254740991,
                                                  },
                                                  {
                                                    type: 'null',
                                                  },
                                                ],
                                              },
                                            },
                                            required: [],
                                            additionalProperties: false,
                                          },
                                          entity_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          entity_type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          egrpou: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          enum_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          enum_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          external_uid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_name: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_size: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_uuid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          from: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          is_discount_recalculated: {
                                            anyOf: [
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          is_total_sum_recalculated: {
                                            anyOf: [
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          kpp: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          mfo: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          metadata: {
                                            anyOf: [
                                              {
                                                type: 'object',
                                                maxProperties: 64,
                                                propertyNames: {
                                                  type: 'string',
                                                  minLength: 1,
                                                  maxLength: 64,
                                                  pattern:
                                                    '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                },
                                                additionalProperties: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                              },
                                              {
                                                type: 'array',
                                                maxItems: 50,
                                                items: {
                                                  type: 'object',
                                                  maxProperties: 64,
                                                  propertyNames: {
                                                    type: 'string',
                                                    minLength: 1,
                                                    maxLength: 64,
                                                    pattern:
                                                      '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                  },
                                                  additionalProperties: {
                                                    anyOf: [
                                                      {
                                                        type: 'string',
                                                      },
                                                      {
                                                        type: 'integer',
                                                        minimum: -9007199254740991,
                                                        maximum: 9007199254740991,
                                                      },
                                                      {
                                                        type: 'boolean',
                                                      },
                                                      {
                                                        type: 'null',
                                                      },
                                                    ],
                                                  },
                                                },
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          name: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          oked: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          phone: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          product_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          quantity: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          real_address: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          sku: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          state: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          tax_registration_reason_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          to: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          total_sum: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unit_price: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unit_type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unp: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          value: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_id: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_rate_id: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_rate_value: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          version_uuid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          zip: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                        },
                                        required: [],
                                        additionalProperties: false,
                                      },
                                      {
                                        type: 'array',
                                        maxItems: 50,
                                        items: {
                                          anyOf: [
                                            {
                                              anyOf: [
                                                {
                                                  type: 'string',
                                                },
                                                {
                                                  type: 'integer',
                                                  minimum: -9007199254740991,
                                                  maximum: 9007199254740991,
                                                },
                                                {
                                                  type: 'boolean',
                                                },
                                                {
                                                  type: 'null',
                                                },
                                              ],
                                            },
                                            {
                                              type: 'object',
                                              properties: {
                                                address: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                address_line_1: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                address_line_2: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                bank_account_number: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                bank_code: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                bin: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                bonus_points_per_purchase: {
                                                  anyOf: [
                                                    {
                                                      type: 'number',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                catalog_element_id: {
                                                  anyOf: [
                                                    {
                                                      type: 'integer',
                                                      format: 'int64',
                                                      minimum: 1,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                catalog_id: {
                                                  anyOf: [
                                                    {
                                                      type: 'integer',
                                                      format: 'int64',
                                                      minimum: 1,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                city: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                country: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                description: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                director: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                discount: {
                                                  type: 'object',
                                                  properties: {
                                                    type: {
                                                      anyOf: [
                                                        {
                                                          enum: ['amount', 'percentage'],
                                                          type: 'string',
                                                        },
                                                        {
                                                          type: 'null',
                                                        },
                                                      ],
                                                    },
                                                    value: {
                                                      anyOf: [
                                                        {
                                                          type: 'number',
                                                          minimum: -9007199254740991,
                                                          maximum: 9007199254740991,
                                                        },
                                                        {
                                                          type: 'null',
                                                        },
                                                      ],
                                                    },
                                                  },
                                                  required: [],
                                                  additionalProperties: false,
                                                },
                                                entity_id: {
                                                  anyOf: [
                                                    {
                                                      type: 'integer',
                                                      format: 'int64',
                                                      minimum: 1,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                entity_type: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                egrpou: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                enum_code: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                enum_id: {
                                                  anyOf: [
                                                    {
                                                      type: 'integer',
                                                      format: 'int64',
                                                      minimum: 1,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                external_uid: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                file_name: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                file_size: {
                                                  anyOf: [
                                                    {
                                                      type: 'number',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                file_uuid: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                from: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                is_discount_recalculated: {
                                                  anyOf: [
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                is_total_sum_recalculated: {
                                                  anyOf: [
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                kpp: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                mfo: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                metadata: {
                                                  anyOf: [
                                                    {
                                                      type: 'object',
                                                      maxProperties: 64,
                                                      propertyNames: {
                                                        type: 'string',
                                                        minLength: 1,
                                                        maxLength: 64,
                                                        pattern:
                                                          '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                      },
                                                      additionalProperties: {
                                                        anyOf: [
                                                          {
                                                            type: 'string',
                                                          },
                                                          {
                                                            type: 'integer',
                                                            minimum: -9007199254740991,
                                                            maximum: 9007199254740991,
                                                          },
                                                          {
                                                            type: 'boolean',
                                                          },
                                                          {
                                                            type: 'null',
                                                          },
                                                        ],
                                                      },
                                                    },
                                                    {
                                                      type: 'array',
                                                      maxItems: 50,
                                                      items: {
                                                        type: 'object',
                                                        maxProperties: 64,
                                                        propertyNames: {
                                                          type: 'string',
                                                          minLength: 1,
                                                          maxLength: 64,
                                                          pattern:
                                                            '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                        },
                                                        additionalProperties: {
                                                          anyOf: [
                                                            {
                                                              type: 'string',
                                                            },
                                                            {
                                                              type: 'integer',
                                                              minimum: -9007199254740991,
                                                              maximum: 9007199254740991,
                                                            },
                                                            {
                                                              type: 'boolean',
                                                            },
                                                            {
                                                              type: 'null',
                                                            },
                                                          ],
                                                        },
                                                      },
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                name: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                oked: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                phone: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                product_id: {
                                                  anyOf: [
                                                    {
                                                      type: 'integer',
                                                      format: 'int64',
                                                      minimum: 1,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                quantity: {
                                                  anyOf: [
                                                    {
                                                      type: 'number',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                real_address: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                sku: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                state: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                tax_registration_reason_code: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                to: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                total_sum: {
                                                  anyOf: [
                                                    {
                                                      type: 'number',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                type: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                unit_price: {
                                                  anyOf: [
                                                    {
                                                      type: 'number',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                unit_type: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                unp: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                value: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                vat_id: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                vat_rate_id: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                vat_rate_value: {
                                                  anyOf: [
                                                    {
                                                      type: 'number',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                version_uuid: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                                zip: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                              },
                                              required: [],
                                              additionalProperties: false,
                                            },
                                          ],
                                        },
                                      },
                                    ],
                                  },
                                },
                                required: ['value'],
                                additionalProperties: false,
                              },
                            },
                          },
                          required: ['values'],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: [],
                    additionalProperties: false,
                  },
                },
                companies: {
                  type: 'array',
                  maxItems: 50,
                  items: {
                    type: 'object',
                    properties: {
                      id: {
                        type: 'integer',
                        format: 'int64',
                        minimum: 1,
                        maximum: 9007199254740991,
                      },
                      name: {
                        type: 'string',
                      },
                    },
                    required: [],
                    additionalProperties: false,
                  },
                },
                source: {
                  type: 'object',
                  properties: {
                    external_id: {
                      anyOf: [
                        {
                          type: 'string',
                        },
                        {
                          type: 'integer',
                          format: 'int32',
                          minimum: -2147483648,
                          maximum: 2147483647,
                        },
                        {
                          type: 'boolean',
                        },
                      ],
                    },
                    type: {
                      type: 'string',
                    },
                  },
                  required: [],
                  additionalProperties: false,
                },
              },
              required: [],
              additionalProperties: false,
            },
            closed_at: {
              type: 'integer',
              minimum: 0,
              maximum: 9007199254740991,
            },
            created_at: {
              type: 'integer',
              minimum: 0,
              maximum: 9007199254740991,
            },
            created_by: {
              type: 'integer',
              format: 'int64',
              minimum: 0,
              maximum: 9007199254740991,
            },
            custom_fields_values: {
              anyOf: [
                {
                  type: 'array',
                  maxItems: 50,
                  items: {
                    type: 'object',
                    properties: {
                      field_code: {
                        type: 'string',
                        minLength: 1,
                      },
                      field_id: {
                        type: 'integer',
                        format: 'int64',
                        minimum: 1,
                        maximum: 9007199254740991,
                      },
                      values: {
                        type: 'array',
                        maxItems: 50,
                        items: {
                          type: 'object',
                          properties: {
                            enum_code: {
                              type: 'string',
                              minLength: 1,
                            },
                            enum_id: {
                              type: 'integer',
                              format: 'int64',
                              minimum: 1,
                              maximum: 9007199254740991,
                            },
                            value: {
                              anyOf: [
                                {
                                  anyOf: [
                                    {
                                      type: 'string',
                                    },
                                    {
                                      type: 'integer',
                                      minimum: -9007199254740991,
                                      maximum: 9007199254740991,
                                    },
                                    {
                                      type: 'boolean',
                                    },
                                    {
                                      type: 'null',
                                    },
                                  ],
                                },
                                {
                                  type: 'object',
                                  properties: {
                                    address: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    address_line_1: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    address_line_2: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    bank_account_number: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    bank_code: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    bin: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    bonus_points_per_purchase: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    catalog_element_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    catalog_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    city: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    country: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    description: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    director: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    discount: {
                                      type: 'object',
                                      properties: {
                                        type: {
                                          anyOf: [
                                            {
                                              enum: ['amount', 'percentage'],
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        value: {
                                          anyOf: [
                                            {
                                              type: 'number',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                      },
                                      required: [],
                                      additionalProperties: false,
                                    },
                                    entity_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    entity_type: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    egrpou: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    enum_code: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    enum_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    external_uid: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    file_name: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    file_size: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    file_uuid: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    from: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    is_discount_recalculated: {
                                      anyOf: [
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    is_total_sum_recalculated: {
                                      anyOf: [
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    kpp: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    mfo: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    metadata: {
                                      anyOf: [
                                        {
                                          type: 'object',
                                          maxProperties: 64,
                                          propertyNames: {
                                            type: 'string',
                                            minLength: 1,
                                            maxLength: 64,
                                            pattern:
                                              '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                          },
                                          additionalProperties: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                        },
                                        {
                                          type: 'array',
                                          maxItems: 50,
                                          items: {
                                            type: 'object',
                                            maxProperties: 64,
                                            propertyNames: {
                                              type: 'string',
                                              minLength: 1,
                                              maxLength: 64,
                                              pattern:
                                                '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                            },
                                            additionalProperties: {
                                              anyOf: [
                                                {
                                                  type: 'string',
                                                },
                                                {
                                                  type: 'integer',
                                                  minimum: -9007199254740991,
                                                  maximum: 9007199254740991,
                                                },
                                                {
                                                  type: 'boolean',
                                                },
                                                {
                                                  type: 'null',
                                                },
                                              ],
                                            },
                                          },
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    name: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    oked: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    phone: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    product_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    quantity: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    real_address: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    sku: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    state: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    tax_registration_reason_code: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    to: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    total_sum: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    type: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    unit_price: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    unit_type: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    unp: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    value: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    vat_id: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    vat_rate_id: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    vat_rate_value: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    version_uuid: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    zip: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                  },
                                  required: [],
                                  additionalProperties: false,
                                },
                                {
                                  type: 'array',
                                  maxItems: 50,
                                  items: {
                                    anyOf: [
                                      {
                                        anyOf: [
                                          {
                                            type: 'string',
                                          },
                                          {
                                            type: 'integer',
                                            minimum: -9007199254740991,
                                            maximum: 9007199254740991,
                                          },
                                          {
                                            type: 'boolean',
                                          },
                                          {
                                            type: 'null',
                                          },
                                        ],
                                      },
                                      {
                                        type: 'object',
                                        properties: {
                                          address: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          address_line_1: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          address_line_2: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bank_account_number: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bank_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bin: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bonus_points_per_purchase: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          catalog_element_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          catalog_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          city: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          country: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          description: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          director: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          discount: {
                                            type: 'object',
                                            properties: {
                                              type: {
                                                anyOf: [
                                                  {
                                                    enum: ['amount', 'percentage'],
                                                    type: 'string',
                                                  },
                                                  {
                                                    type: 'null',
                                                  },
                                                ],
                                              },
                                              value: {
                                                anyOf: [
                                                  {
                                                    type: 'number',
                                                    minimum: -9007199254740991,
                                                    maximum: 9007199254740991,
                                                  },
                                                  {
                                                    type: 'null',
                                                  },
                                                ],
                                              },
                                            },
                                            required: [],
                                            additionalProperties: false,
                                          },
                                          entity_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          entity_type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          egrpou: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          enum_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          enum_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          external_uid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_name: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_size: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_uuid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          from: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          is_discount_recalculated: {
                                            anyOf: [
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          is_total_sum_recalculated: {
                                            anyOf: [
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          kpp: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          mfo: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          metadata: {
                                            anyOf: [
                                              {
                                                type: 'object',
                                                maxProperties: 64,
                                                propertyNames: {
                                                  type: 'string',
                                                  minLength: 1,
                                                  maxLength: 64,
                                                  pattern:
                                                    '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                },
                                                additionalProperties: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                              },
                                              {
                                                type: 'array',
                                                maxItems: 50,
                                                items: {
                                                  type: 'object',
                                                  maxProperties: 64,
                                                  propertyNames: {
                                                    type: 'string',
                                                    minLength: 1,
                                                    maxLength: 64,
                                                    pattern:
                                                      '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                  },
                                                  additionalProperties: {
                                                    anyOf: [
                                                      {
                                                        type: 'string',
                                                      },
                                                      {
                                                        type: 'integer',
                                                        minimum: -9007199254740991,
                                                        maximum: 9007199254740991,
                                                      },
                                                      {
                                                        type: 'boolean',
                                                      },
                                                      {
                                                        type: 'null',
                                                      },
                                                    ],
                                                  },
                                                },
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          name: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          oked: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          phone: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          product_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          quantity: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          real_address: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          sku: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          state: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          tax_registration_reason_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          to: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          total_sum: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unit_price: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unit_type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unp: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          value: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_id: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_rate_id: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_rate_value: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          version_uuid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          zip: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                        },
                                        required: [],
                                        additionalProperties: false,
                                      },
                                    ],
                                  },
                                },
                              ],
                            },
                          },
                          required: ['value'],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: ['values'],
                    additionalProperties: false,
                  },
                },
                {
                  type: 'null',
                },
              ],
            },
            group_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            loss_reason_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            name: {
              type: 'string',
              minLength: 1,
            },
            pipeline_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            price: {
              type: 'integer',
              minimum: 0,
              maximum: 9007199254740991,
            },
            request_id: {
              type: 'string',
              minLength: 1,
            },
            responsible_user_id: {
              type: 'integer',
              format: 'int64',
              minimum: 0,
              maximum: 9007199254740991,
            },
            status_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            tags_to_add: {
              type: 'array',
              maxItems: 50,
              items: {
                type: 'object',
                properties: {
                  color: {
                    type: 'string',
                    minLength: 1,
                  },
                  id: {
                    type: 'integer',
                    format: 'int64',
                    minimum: 1,
                    maximum: 9007199254740991,
                  },
                  name: {
                    type: 'string',
                    minLength: 1,
                  },
                },
                required: [],
                additionalProperties: false,
              },
            },
            updated_at: {
              type: 'integer',
              minimum: 0,
              maximum: 9007199254740991,
            },
            updated_by: {
              type: 'integer',
              format: 'int64',
              minimum: 0,
              maximum: 9007199254740991,
            },
            visitor_uid: {
              type: 'string',
              minLength: 1,
            },
          },
          required: [],
          additionalProperties: false,
        },
      },
    },
    '["amocrm","crm","PATCH","/api/v4/leads"]': {
      requestBodySchema: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        items: {
          type: 'object',
          properties: {
            closed_at: {
              type: 'integer',
              minimum: 0,
              maximum: 9007199254740991,
            },
            custom_fields_values: {
              anyOf: [
                {
                  type: 'array',
                  maxItems: 50,
                  items: {
                    type: 'object',
                    properties: {
                      field_code: {
                        type: 'string',
                        minLength: 1,
                      },
                      field_id: {
                        type: 'integer',
                        format: 'int64',
                        minimum: 1,
                        maximum: 9007199254740991,
                      },
                      values: {
                        type: 'array',
                        maxItems: 50,
                        items: {
                          type: 'object',
                          properties: {
                            enum_code: {
                              type: 'string',
                              minLength: 1,
                            },
                            enum_id: {
                              type: 'integer',
                              format: 'int64',
                              minimum: 1,
                              maximum: 9007199254740991,
                            },
                            value: {
                              anyOf: [
                                {
                                  anyOf: [
                                    {
                                      type: 'string',
                                    },
                                    {
                                      type: 'integer',
                                      minimum: -9007199254740991,
                                      maximum: 9007199254740991,
                                    },
                                    {
                                      type: 'boolean',
                                    },
                                    {
                                      type: 'null',
                                    },
                                  ],
                                },
                                {
                                  type: 'object',
                                  properties: {
                                    address: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    address_line_1: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    address_line_2: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    bank_account_number: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    bank_code: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    bin: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    bonus_points_per_purchase: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    catalog_element_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    catalog_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    city: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    country: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    description: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    director: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    discount: {
                                      type: 'object',
                                      properties: {
                                        type: {
                                          anyOf: [
                                            {
                                              enum: ['amount', 'percentage'],
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        value: {
                                          anyOf: [
                                            {
                                              type: 'number',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                      },
                                      required: [],
                                      additionalProperties: false,
                                    },
                                    entity_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    entity_type: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    egrpou: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    enum_code: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    enum_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    external_uid: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    file_name: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    file_size: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    file_uuid: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    from: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    is_discount_recalculated: {
                                      anyOf: [
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    is_total_sum_recalculated: {
                                      anyOf: [
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    kpp: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    mfo: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    metadata: {
                                      anyOf: [
                                        {
                                          type: 'object',
                                          maxProperties: 64,
                                          propertyNames: {
                                            type: 'string',
                                            minLength: 1,
                                            maxLength: 64,
                                            pattern:
                                              '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                          },
                                          additionalProperties: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                        },
                                        {
                                          type: 'array',
                                          maxItems: 50,
                                          items: {
                                            type: 'object',
                                            maxProperties: 64,
                                            propertyNames: {
                                              type: 'string',
                                              minLength: 1,
                                              maxLength: 64,
                                              pattern:
                                                '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                            },
                                            additionalProperties: {
                                              anyOf: [
                                                {
                                                  type: 'string',
                                                },
                                                {
                                                  type: 'integer',
                                                  minimum: -9007199254740991,
                                                  maximum: 9007199254740991,
                                                },
                                                {
                                                  type: 'boolean',
                                                },
                                                {
                                                  type: 'null',
                                                },
                                              ],
                                            },
                                          },
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    name: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    oked: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    phone: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    product_id: {
                                      anyOf: [
                                        {
                                          type: 'integer',
                                          format: 'int64',
                                          minimum: 1,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    quantity: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    real_address: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    sku: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    state: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    tax_registration_reason_code: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    to: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    total_sum: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    type: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    unit_price: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    unit_type: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    unp: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    value: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    vat_id: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    vat_rate_id: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    vat_rate_value: {
                                      anyOf: [
                                        {
                                          type: 'number',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    version_uuid: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    zip: {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                  },
                                  required: [],
                                  additionalProperties: false,
                                },
                                {
                                  type: 'array',
                                  maxItems: 50,
                                  items: {
                                    anyOf: [
                                      {
                                        anyOf: [
                                          {
                                            type: 'string',
                                          },
                                          {
                                            type: 'integer',
                                            minimum: -9007199254740991,
                                            maximum: 9007199254740991,
                                          },
                                          {
                                            type: 'boolean',
                                          },
                                          {
                                            type: 'null',
                                          },
                                        ],
                                      },
                                      {
                                        type: 'object',
                                        properties: {
                                          address: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          address_line_1: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          address_line_2: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bank_account_number: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bank_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bin: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          bonus_points_per_purchase: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          catalog_element_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          catalog_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          city: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          country: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          description: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          director: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          discount: {
                                            type: 'object',
                                            properties: {
                                              type: {
                                                anyOf: [
                                                  {
                                                    enum: ['amount', 'percentage'],
                                                    type: 'string',
                                                  },
                                                  {
                                                    type: 'null',
                                                  },
                                                ],
                                              },
                                              value: {
                                                anyOf: [
                                                  {
                                                    type: 'number',
                                                    minimum: -9007199254740991,
                                                    maximum: 9007199254740991,
                                                  },
                                                  {
                                                    type: 'null',
                                                  },
                                                ],
                                              },
                                            },
                                            required: [],
                                            additionalProperties: false,
                                          },
                                          entity_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          entity_type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          egrpou: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          enum_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          enum_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          external_uid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_name: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_size: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          file_uuid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          from: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          is_discount_recalculated: {
                                            anyOf: [
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          is_total_sum_recalculated: {
                                            anyOf: [
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          kpp: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          mfo: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          metadata: {
                                            anyOf: [
                                              {
                                                type: 'object',
                                                maxProperties: 64,
                                                propertyNames: {
                                                  type: 'string',
                                                  minLength: 1,
                                                  maxLength: 64,
                                                  pattern:
                                                    '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                },
                                                additionalProperties: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                              },
                                              {
                                                type: 'array',
                                                maxItems: 50,
                                                items: {
                                                  type: 'object',
                                                  maxProperties: 64,
                                                  propertyNames: {
                                                    type: 'string',
                                                    minLength: 1,
                                                    maxLength: 64,
                                                    pattern:
                                                      '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                  },
                                                  additionalProperties: {
                                                    anyOf: [
                                                      {
                                                        type: 'string',
                                                      },
                                                      {
                                                        type: 'integer',
                                                        minimum: -9007199254740991,
                                                        maximum: 9007199254740991,
                                                      },
                                                      {
                                                        type: 'boolean',
                                                      },
                                                      {
                                                        type: 'null',
                                                      },
                                                    ],
                                                  },
                                                },
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          name: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          oked: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          phone: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          product_id: {
                                            anyOf: [
                                              {
                                                type: 'integer',
                                                format: 'int64',
                                                minimum: 1,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          quantity: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          real_address: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          sku: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          state: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          tax_registration_reason_code: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          to: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          total_sum: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unit_price: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unit_type: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          unp: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          value: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_id: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_rate_id: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          vat_rate_value: {
                                            anyOf: [
                                              {
                                                type: 'number',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          version_uuid: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                          zip: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                        },
                                        required: [],
                                        additionalProperties: false,
                                      },
                                    ],
                                  },
                                },
                              ],
                            },
                          },
                          required: ['value'],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: ['values'],
                    additionalProperties: false,
                  },
                },
                {
                  type: 'null',
                },
              ],
            },
            group_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            loss_reason_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            name: {
              type: 'string',
              minLength: 1,
            },
            pipeline_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            price: {
              type: 'integer',
              minimum: 0,
              maximum: 9007199254740991,
            },
            responsible_user_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            status_id: {
              type: 'integer',
              format: 'int64',
              minimum: 1,
              maximum: 9007199254740991,
            },
            tags_to_add: {
              type: 'array',
              maxItems: 50,
              items: {
                type: 'object',
                properties: {
                  color: {
                    type: 'string',
                    minLength: 1,
                  },
                  id: {
                    type: 'integer',
                    format: 'int64',
                    minimum: 1,
                    maximum: 9007199254740991,
                  },
                  name: {
                    type: 'string',
                    minLength: 1,
                  },
                },
                required: [],
                additionalProperties: false,
              },
            },
            tags_to_delete: {
              type: 'array',
              maxItems: 50,
              items: {
                type: 'object',
                properties: {
                  color: {
                    type: 'string',
                    minLength: 1,
                  },
                  id: {
                    type: 'integer',
                    format: 'int64',
                    minimum: 1,
                    maximum: 9007199254740991,
                  },
                  name: {
                    type: 'string',
                    minLength: 1,
                  },
                },
                required: [],
                additionalProperties: false,
              },
            },
            updated_at: {
              type: 'integer',
              minimum: 0,
              maximum: 9007199254740991,
            },
            updated_by: {
              type: 'integer',
              format: 'int64',
              minimum: 0,
              maximum: 9007199254740991,
            },
          },
          required: ['id'],
          additionalProperties: false,
        },
      },
    },
    '["amocrm","crm","PATCH","/api/v4/leads/{id}"]': {
      requestBodySchema: {
        type: 'object',
        properties: {
          closed_at: {
            type: 'integer',
            minimum: 0,
            maximum: 9007199254740991,
          },
          custom_fields_values: {
            anyOf: [
              {
                type: 'array',
                maxItems: 50,
                items: {
                  type: 'object',
                  properties: {
                    field_code: {
                      type: 'string',
                      minLength: 1,
                    },
                    field_id: {
                      type: 'integer',
                      format: 'int64',
                      minimum: 1,
                      maximum: 9007199254740991,
                    },
                    values: {
                      type: 'array',
                      maxItems: 50,
                      items: {
                        type: 'object',
                        properties: {
                          enum_code: {
                            type: 'string',
                            minLength: 1,
                          },
                          enum_id: {
                            type: 'integer',
                            format: 'int64',
                            minimum: 1,
                            maximum: 9007199254740991,
                          },
                          value: {
                            anyOf: [
                              {
                                anyOf: [
                                  {
                                    type: 'string',
                                  },
                                  {
                                    type: 'integer',
                                    minimum: -9007199254740991,
                                    maximum: 9007199254740991,
                                  },
                                  {
                                    type: 'boolean',
                                  },
                                  {
                                    type: 'null',
                                  },
                                ],
                              },
                              {
                                type: 'object',
                                properties: {
                                  address: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  address_line_1: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  address_line_2: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  bank_account_number: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  bank_code: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  bin: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  bonus_points_per_purchase: {
                                    anyOf: [
                                      {
                                        type: 'number',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  catalog_element_id: {
                                    anyOf: [
                                      {
                                        type: 'integer',
                                        format: 'int64',
                                        minimum: 1,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  catalog_id: {
                                    anyOf: [
                                      {
                                        type: 'integer',
                                        format: 'int64',
                                        minimum: 1,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  city: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  country: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  description: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  director: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  discount: {
                                    type: 'object',
                                    properties: {
                                      type: {
                                        anyOf: [
                                          {
                                            enum: ['amount', 'percentage'],
                                            type: 'string',
                                          },
                                          {
                                            type: 'null',
                                          },
                                        ],
                                      },
                                      value: {
                                        anyOf: [
                                          {
                                            type: 'number',
                                            minimum: -9007199254740991,
                                            maximum: 9007199254740991,
                                          },
                                          {
                                            type: 'null',
                                          },
                                        ],
                                      },
                                    },
                                    required: [],
                                    additionalProperties: false,
                                  },
                                  entity_id: {
                                    anyOf: [
                                      {
                                        type: 'integer',
                                        format: 'int64',
                                        minimum: 1,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  entity_type: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  egrpou: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  enum_code: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  enum_id: {
                                    anyOf: [
                                      {
                                        type: 'integer',
                                        format: 'int64',
                                        minimum: 1,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  external_uid: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'integer',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'boolean',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  file_name: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  file_size: {
                                    anyOf: [
                                      {
                                        type: 'number',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  file_uuid: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  from: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'integer',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'boolean',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  is_discount_recalculated: {
                                    anyOf: [
                                      {
                                        type: 'boolean',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  is_total_sum_recalculated: {
                                    anyOf: [
                                      {
                                        type: 'boolean',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  kpp: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  mfo: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  metadata: {
                                    anyOf: [
                                      {
                                        type: 'object',
                                        maxProperties: 64,
                                        propertyNames: {
                                          type: 'string',
                                          minLength: 1,
                                          maxLength: 64,
                                          pattern:
                                            '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                        },
                                        additionalProperties: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'integer',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                      },
                                      {
                                        type: 'array',
                                        maxItems: 50,
                                        items: {
                                          type: 'object',
                                          maxProperties: 64,
                                          propertyNames: {
                                            type: 'string',
                                            minLength: 1,
                                            maxLength: 64,
                                            pattern:
                                              '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                          },
                                          additionalProperties: {
                                            anyOf: [
                                              {
                                                type: 'string',
                                              },
                                              {
                                                type: 'integer',
                                                minimum: -9007199254740991,
                                                maximum: 9007199254740991,
                                              },
                                              {
                                                type: 'boolean',
                                              },
                                              {
                                                type: 'null',
                                              },
                                            ],
                                          },
                                        },
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  name: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  oked: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  phone: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  product_id: {
                                    anyOf: [
                                      {
                                        type: 'integer',
                                        format: 'int64',
                                        minimum: 1,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  quantity: {
                                    anyOf: [
                                      {
                                        type: 'number',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  real_address: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  sku: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'integer',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'boolean',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  state: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  tax_registration_reason_code: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  to: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'integer',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'boolean',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  total_sum: {
                                    anyOf: [
                                      {
                                        type: 'number',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  type: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  unit_price: {
                                    anyOf: [
                                      {
                                        type: 'number',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  unit_type: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  unp: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  value: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'integer',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'boolean',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  vat_id: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  vat_rate_id: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'integer',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'boolean',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  vat_rate_value: {
                                    anyOf: [
                                      {
                                        type: 'number',
                                        minimum: -9007199254740991,
                                        maximum: 9007199254740991,
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  version_uuid: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                  zip: {
                                    anyOf: [
                                      {
                                        type: 'string',
                                      },
                                      {
                                        type: 'null',
                                      },
                                    ],
                                  },
                                },
                                required: [],
                                additionalProperties: false,
                              },
                              {
                                type: 'array',
                                maxItems: 50,
                                items: {
                                  anyOf: [
                                    {
                                      anyOf: [
                                        {
                                          type: 'string',
                                        },
                                        {
                                          type: 'integer',
                                          minimum: -9007199254740991,
                                          maximum: 9007199254740991,
                                        },
                                        {
                                          type: 'boolean',
                                        },
                                        {
                                          type: 'null',
                                        },
                                      ],
                                    },
                                    {
                                      type: 'object',
                                      properties: {
                                        address: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        address_line_1: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        address_line_2: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        bank_account_number: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        bank_code: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        bin: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        bonus_points_per_purchase: {
                                          anyOf: [
                                            {
                                              type: 'number',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        catalog_element_id: {
                                          anyOf: [
                                            {
                                              type: 'integer',
                                              format: 'int64',
                                              minimum: 1,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        catalog_id: {
                                          anyOf: [
                                            {
                                              type: 'integer',
                                              format: 'int64',
                                              minimum: 1,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        city: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        country: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        description: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        director: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        discount: {
                                          type: 'object',
                                          properties: {
                                            type: {
                                              anyOf: [
                                                {
                                                  enum: ['amount', 'percentage'],
                                                  type: 'string',
                                                },
                                                {
                                                  type: 'null',
                                                },
                                              ],
                                            },
                                            value: {
                                              anyOf: [
                                                {
                                                  type: 'number',
                                                  minimum: -9007199254740991,
                                                  maximum: 9007199254740991,
                                                },
                                                {
                                                  type: 'null',
                                                },
                                              ],
                                            },
                                          },
                                          required: [],
                                          additionalProperties: false,
                                        },
                                        entity_id: {
                                          anyOf: [
                                            {
                                              type: 'integer',
                                              format: 'int64',
                                              minimum: 1,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        entity_type: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        egrpou: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        enum_code: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        enum_id: {
                                          anyOf: [
                                            {
                                              type: 'integer',
                                              format: 'int64',
                                              minimum: 1,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        external_uid: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'integer',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        file_name: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        file_size: {
                                          anyOf: [
                                            {
                                              type: 'number',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        file_uuid: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        from: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'integer',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        is_discount_recalculated: {
                                          anyOf: [
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        is_total_sum_recalculated: {
                                          anyOf: [
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        kpp: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        mfo: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        metadata: {
                                          anyOf: [
                                            {
                                              type: 'object',
                                              maxProperties: 64,
                                              propertyNames: {
                                                type: 'string',
                                                minLength: 1,
                                                maxLength: 64,
                                                pattern:
                                                  '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                              },
                                              additionalProperties: {
                                                anyOf: [
                                                  {
                                                    type: 'string',
                                                  },
                                                  {
                                                    type: 'integer',
                                                    minimum: -9007199254740991,
                                                    maximum: 9007199254740991,
                                                  },
                                                  {
                                                    type: 'boolean',
                                                  },
                                                  {
                                                    type: 'null',
                                                  },
                                                ],
                                              },
                                            },
                                            {
                                              type: 'array',
                                              maxItems: 50,
                                              items: {
                                                type: 'object',
                                                maxProperties: 64,
                                                propertyNames: {
                                                  type: 'string',
                                                  minLength: 1,
                                                  maxLength: 64,
                                                  pattern:
                                                    '^(?!__proto__$|prototype$|constructor$)[A-Za-z0-9_.-]+$',
                                                },
                                                additionalProperties: {
                                                  anyOf: [
                                                    {
                                                      type: 'string',
                                                    },
                                                    {
                                                      type: 'integer',
                                                      minimum: -9007199254740991,
                                                      maximum: 9007199254740991,
                                                    },
                                                    {
                                                      type: 'boolean',
                                                    },
                                                    {
                                                      type: 'null',
                                                    },
                                                  ],
                                                },
                                              },
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        name: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        oked: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        phone: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        product_id: {
                                          anyOf: [
                                            {
                                              type: 'integer',
                                              format: 'int64',
                                              minimum: 1,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        quantity: {
                                          anyOf: [
                                            {
                                              type: 'number',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        real_address: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        sku: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'integer',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        state: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        tax_registration_reason_code: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        to: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'integer',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        total_sum: {
                                          anyOf: [
                                            {
                                              type: 'number',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        type: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        unit_price: {
                                          anyOf: [
                                            {
                                              type: 'number',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        unit_type: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        unp: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        value: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'integer',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        vat_id: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        vat_rate_id: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'integer',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'boolean',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        vat_rate_value: {
                                          anyOf: [
                                            {
                                              type: 'number',
                                              minimum: -9007199254740991,
                                              maximum: 9007199254740991,
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        version_uuid: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                        zip: {
                                          anyOf: [
                                            {
                                              type: 'string',
                                            },
                                            {
                                              type: 'null',
                                            },
                                          ],
                                        },
                                      },
                                      required: [],
                                      additionalProperties: false,
                                    },
                                  ],
                                },
                              },
                            ],
                          },
                        },
                        required: ['value'],
                        additionalProperties: false,
                      },
                    },
                  },
                  required: ['values'],
                  additionalProperties: false,
                },
              },
              {
                type: 'null',
              },
            ],
          },
          group_id: {
            type: 'integer',
            format: 'int64',
            minimum: 1,
            maximum: 9007199254740991,
          },
          loss_reason_id: {
            type: 'integer',
            format: 'int64',
            minimum: 1,
            maximum: 9007199254740991,
          },
          name: {
            type: 'string',
            minLength: 1,
          },
          pipeline_id: {
            type: 'integer',
            format: 'int64',
            minimum: 1,
            maximum: 9007199254740991,
          },
          price: {
            type: 'integer',
            minimum: 0,
            maximum: 9007199254740991,
          },
          responsible_user_id: {
            type: 'integer',
            format: 'int64',
            minimum: 1,
            maximum: 9007199254740991,
          },
          status_id: {
            type: 'integer',
            format: 'int64',
            minimum: 1,
            maximum: 9007199254740991,
          },
          tags_to_add: {
            type: 'array',
            maxItems: 50,
            items: {
              type: 'object',
              properties: {
                color: {
                  type: 'string',
                  minLength: 1,
                },
                id: {
                  type: 'integer',
                  format: 'int64',
                  minimum: 1,
                  maximum: 9007199254740991,
                },
                name: {
                  type: 'string',
                  minLength: 1,
                },
              },
              required: [],
              additionalProperties: false,
            },
          },
          tags_to_delete: {
            type: 'array',
            maxItems: 50,
            items: {
              type: 'object',
              properties: {
                color: {
                  type: 'string',
                  minLength: 1,
                },
                id: {
                  type: 'integer',
                  format: 'int64',
                  minimum: 1,
                  maximum: 9007199254740991,
                },
                name: {
                  type: 'string',
                  minLength: 1,
                },
              },
              required: [],
              additionalProperties: false,
            },
          },
          updated_at: {
            type: 'integer',
            minimum: 0,
            maximum: 9007199254740991,
          },
          updated_by: {
            type: 'integer',
            format: 'int64',
            minimum: 0,
            maximum: 9007199254740991,
          },
        },
        required: [],
        additionalProperties: false,
      },
    },
  },
} as const;
