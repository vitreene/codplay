/** Names the control messages that are always available to a plugin. */
export type SightyPluginControlMessages = Readonly<{
  activate: string
  deactivate: string
  pause: string
}>

/** Supplies the default vocabulary for optional plugin data messages. */
export type SightyPluginMessageConfiguration = Readonly<{
  controls?: Partial<SightyPluginControlMessages>
  dataMessage?: string
}>

/** Resolved control and optional data message names for one runtime. */
export type ResolvedSightyPluginMessageConfiguration = Readonly<{
  controls: SightyPluginControlMessages
  dataMessage: string
}>

/** Default control names shared with the existing Sighty and telco vocabulary. */
export const DEFAULT_SIGHTY_PLUGIN_CONTROL_MESSAGES: SightyPluginControlMessages = {
  activate: 'on',
  deactivate: 'off',
  pause: 'pause',
}

/** Default namespaced message used to deliver plugin data. */
export const DEFAULT_SIGHTY_PLUGIN_DATA_MESSAGE = 'sighty:data'

/** Validates the control names configured for one Sighty runtime. */
export function resolvePluginMessageConfiguration(
  configuration: SightyPluginMessageConfiguration | undefined,
): ResolvedSightyPluginMessageConfiguration {
  const controls = {
    ...DEFAULT_SIGHTY_PLUGIN_CONTROL_MESSAGES,
    ...configuration?.controls,
  }
  const names = Object.values(controls)
  if (names.some((name) => typeof name !== 'string' || name.trim().length === 0)) {
    throw new Error('Sighty plugin control message names must be non-empty strings.')
  }
  if (new Set(names).size !== names.length) {
    throw new Error('Sighty plugin control message names must be unique.')
  }
  if (configuration?.dataMessage !== undefined && configuration.dataMessage.trim().length === 0) {
    throw new Error('Sighty plugin data message name must be a non-empty string.')
  }
  return { controls, dataMessage: configuration?.dataMessage ?? DEFAULT_SIGHTY_PLUGIN_DATA_MESSAGE }
}
