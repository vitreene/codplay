import type { LearningDocument } from '../../document/learning-document'
import type { ProjectTestState } from '../../reading/learning-test-state-types'
import { MEDIA_TYPE } from '../../../../core/media/media-config'
import { mediaTypeFromMimeType } from '../../../../domain/media/media-resource-service'
import type { LearningBdc, LearningChapter, LearningDocumentData, LearningPage } from '../../document/learning-document-types'
import type { ChapterId, PageId } from '../../../../core/document/content-document-types'
import type { RichTextNode } from '../../../../resources/bdcs/section/domain/section-types'
import type { AuthoredTextValue } from '../../../../resources/document/rich-text-types'
import type { ProfileCondition, ProfileConstraint, ProfileConditionRow, ProfileDefinition, ProfileProperty, ProfileValue, ReadingConstraint, SummarySettings } from './learning-profile-types'
import { scenarioChapterAncestors } from '../../organization/learning-scenario-tree'
import { scenarioEntriesForParent, scenarioParentChapterId, scenarioChapterIdsInOrder } from '../../organization/learning-scenario-tree'
import { SCENARIO_ENTRY_KIND } from '../../organization/learning-organization-config'

/** Tells whether the chapter, page or BDC a profile rule targets still exists, wherever it is stored. */
export interface ProfileTargetExistence {
  chapter(id: ChapterId): boolean
  page(id: PageId): boolean
  bdc(id: string): boolean
}

/** Values the profile editor needs to report where one property is still used. */
export interface ProfilePropertyUsageSource {
  readonly summary: Pick<SummarySettings, 'title' | 'description'>
  readonly profile: Pick<ProfileDefinition, 'fieldPropertyIds' | 'constraints'>
  readonly chapters: readonly Pick<LearningChapter, 'id' | 'name'>[]
  readonly pages: readonly Pick<LearningPage, 'id' | 'name'>[]
  readonly bdcs: readonly LearningBdc[]
}

/** Reads the authored data needed to resolve profile visibility without a full document view. */
type ProfileVisibilityDocument = ProfileOrganization & Pick<LearningDocument, 'bdc'>
type ProfileOrganization = Pick<LearningDocument, 'page' | 'chapters'>
  & { data: Pick<LearningDocument['data'], 'profile' | 'chapters' | 'scenarioEntries'> }

export class LearningProfileService {

  /** Applies the one profile-collection rule to preview and scenario preparation. */
  public shouldCollectProfile(fieldPropertyIds: readonly string[], state: ProjectTestState): boolean {
    return state.profileEnabled && fieldPropertyIds.length > 0 && !state.profileSubmitted
  }

  /** Validates the project-owned summary and profile definitions. */
  public assertSummaryProfileInvariants(document: LearningDocument): void {
    const { profile, summary } = document.data
    this.assertSummaryBackground(summary, document.medias.find((media) => media.id === summary.backgroundMediaId))
    if (summary.endChapterDestination === 'summary' && !summary.showAtRoot) {
      throw new Error('Le retour de fin de chapitre exige la présentation racine du Sommaire.')
    }
    const propertiesById = new Map<string, ProfileProperty>()
    for (const property of profile.properties) {
      if (property.id.length === 0 || propertiesById.has(property.id)) throw new Error(`Identifiant de propriété invalide ou dupliqué : ${property.id}`)
      propertiesById.set(property.id, property)
      this.assertPropertyValue(property, property.defaultValue, `Défaut de ${property.name}`)
      this.assertUniqueIds(property.choices.map((choice) => choice.id), `option de ${property.name}`)
      if (property.type !== 'choice-one' && property.type !== 'choice-many' && property.choices.length > 0) {
        throw new Error(`La propriété ${property.name} ne peut pas contenir d’options.`)
      }
    }
    this.assertUniqueIds(profile.fieldPropertyIds, 'champ du Formulaire')
    for (const propertyId of profile.fieldPropertyIds) {
      if (!propertiesById.has(propertyId)) throw this.missingPropertyError(document, propertyId)
    }
    for (const [propertyId, usages] of this.collectProfileReferences(this.profilePropertyUsageSource(document))) {
      if (!propertiesById.has(propertyId)) {
        throw new Error(`Référence à une propriété de profil introuvable : ${propertyId}. Utilisations : ${usages.join(' ; ')}.`)
      }
    }

    const knownChapters = new Set(document.chapters.map((chapter) => chapter.id))
    const knownPages = new Set(document.pages.map((page) => page.id))
    const knownBdcs = new Set(document.bdcs.map((bdc) => bdc.id))
    const exists: ProfileTargetExistence = { chapter: (id) => knownChapters.has(id), page: (id) => knownPages.has(id), bdc: (id) => knownBdcs.has(id) }
    const constraintKeys = new Set<string>()
    for (const constraint of profile.constraints) {
      const key = `${constraint.target.kind}:${constraint.target.id}`
      if (constraintKeys.has(key)) throw new Error(`Une seule visibilité est permise par cible : ${key}`)
      constraintKeys.add(key)
      this.assertTargetExists(constraint.target, exists)
      if (constraint.unmetBehavior === 'lock' && constraint.target.kind === 'bdc') {
        throw new Error(`Le verrouillage de visibilité ne cible pas les BDC : ${key}`)
      }
      if (constraint.conditions.length === 0) throw new Error(`La visibilité ${key} doit contenir au moins une condition.`)
      for (const [index, row] of constraint.conditions.entries()) {
        if (index < constraint.conditions.length - 1 && row.joinWithNext === null) {
          throw new Error(`Connecteur manquant après la condition ${index + 1} de ${key}.`)
        }
        if (index === constraint.conditions.length - 1 && row.joinWithNext !== null) {
          throw new Error(`La dernière condition de ${key} ne peut pas avoir de connecteur suivant.`)
        }
        const property = propertiesById.get(row.propertyId)
        if (property === undefined) throw this.missingPropertyError(document, row.propertyId)
        try {
          this.assertCondition(property, row.condition)
        } catch (error) {
          const usages = this.profilePropertyUsages(document, property.id)
          const detail = usages.length === 0 ? '' : ` Utilisations : ${usages.join(' ; ')}.`
          throw new Error(`${this.errorMessage(error)}${detail}`)
        }
      }
    }

    this.assertReadingConstraints(profile, document.data, exists.chapter)
  }

  /** Checks that the summary background, when there is one, is an existing image. */
  public assertSummaryBackground(summary: SummarySettings, background: { readonly mimeType: string } | undefined): void {
    if (summary.backgroundMediaId === null) return
    if (background === undefined) throw new Error(`Média de fond du Sommaire introuvable : ${summary.backgroundMediaId}`)
    if (mediaTypeFromMimeType(background.mimeType) !== MEDIA_TYPE.IMAGE) {
      throw new Error(`Le média ${summary.backgroundMediaId} ne peut pas servir de fond au Sommaire.`)
    }
  }

  /** Checks that every visibility rule still targets a chapter, page or BDC that exists. */
  public assertConstraintTargetsExist(profile: ProfileDefinition, exists: ProfileTargetExistence): void {
    for (const constraint of profile.constraints) this.assertTargetExists(constraint.target, exists)
  }

  /** Checks the reading rules against the chapters and their order: known targets, one rule per chapter, no cycle. */
  public assertReadingConstraints(
    profile: ProfileDefinition,
    tree: Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'>,
    hasChapter: (chapterId: ChapterId) => boolean,
  ): void {
    const readingTargets = new Set<string>()
    for (const constraint of profile.readingConstraints) {
      if (!hasChapter(constraint.target.id)) throw new Error(`Chapitre cible introuvable : ${constraint.target.id}`)
      if (readingTargets.has(constraint.target.id)) throw new Error(`Une seule règle de lecture est permise par chapitre : ${constraint.target.id}`)
      readingTargets.add(constraint.target.id)
      if (constraint.requirement.kind === 'chapters') {
        if (constraint.requirement.chapterIds.length === 0) {
          throw new Error(`Le prérequis du chapitre ${constraint.target.id} doit désigner au moins un chapitre.`)
        }
        this.assertUniqueIds(constraint.requirement.chapterIds, `chapitre requis pour ${constraint.target.id}`)
        for (const chapterId of constraint.requirement.chapterIds) {
          if (!hasChapter(chapterId)) throw new Error(`Prérequis vers un chapitre introuvable : ${chapterId}`)
        }
      }
    }
    this.assertNoReadingCycle(
      profile.readingConstraints,
      scenarioChapterIdsInOrder(tree),
      new Map(tree.chapters.map((chapter) => {
        const parentChapterId = scenarioParentChapterId(tree, chapter.id)
        const entries = scenarioEntriesForParent(tree, parentChapterId)
        const chapterIndex = entries.findIndex((entry) => entry.kind === SCENARIO_ENTRY_KIND.CHAPTER && entry.chapterId === chapter.id)
        const previousEntry = chapterIndex > 0 ? entries[chapterIndex - 1] : undefined
        return [chapter.id, previousEntry?.kind === SCENARIO_ENTRY_KIND.CHAPTER ? previousEntry.chapterId : undefined]
      })),
    )
  }

  /** Fails when a title or name refers to a profile property the profile does not define. */
  public assertTextProfileReferences(value: AuthoredTextValue, usage: string, properties: readonly ProfileProperty[]): void {
    const collector = this.createReferenceCollector()
    collector.addText(value, usage)
    const known = new Set(properties.map((property) => property.id))
    for (const [propertyId, usages] of collector.references) {
      if (!known.has(propertyId)) {
        throw new Error(`Référence à une propriété de profil introuvable : ${propertyId}. Utilisations : ${usages.join(' ; ')}.`)
      }
    }
  }

  /** Resolves profile defaults without inventing values for absent properties. */
  public resolveProfileValues(
    properties: readonly ProfileProperty[],
    values: Readonly<Record<string, ProfileValue>>,
  ): Readonly<Record<string, ProfileValue>> {
    const resolved: Record<string, ProfileValue> = {}
    for (const property of properties) {
      const value = values[property.id] ?? property.defaultValue
      if (value !== undefined) resolved[property.id] = value
    }
    return resolved
  }

  /** Lists every field, rule and rich-text label that still refers to a property. */
  public profilePropertyUsages(document: LearningDocument, propertyId: string): readonly string[] {
    return this.profilePropertyUsagesFromSource(this.profilePropertyUsageSource(document), propertyId)
  }

  /** Lists property references from the caller's targeted unit projection. */
  public profilePropertyUsagesFromSource(source: ProfilePropertyUsageSource, propertyId: string): readonly string[] {
    const usages = [...(this.collectProfileReferences(source).get(propertyId) ?? [])]
    if (source.profile.fieldPropertyIds.includes(propertyId)) usages.push('champ du Formulaire')
    for (const constraint of source.profile.constraints) {
      if (constraint.conditions.some((condition) => condition.propertyId === propertyId)) {
        usages.push(`visibilité ${constraint.target.kind} ${constraint.target.id}`)
      }
    }
    return usages
  }

  /** Reports missing required fields and values that do not match their property type. */
  public validateProfileValues(
    properties: readonly ProfileProperty[],
    fieldPropertyIds: readonly string[],
    values: Readonly<Record<string, ProfileValue>>,
  ): readonly string[] {
    const errors: string[] = []
    const byId = new Map(properties.map((property) => [property.id, property]))
    for (const propertyId of fieldPropertyIds) {
      const property = byId.get(propertyId)
      if (property === undefined) continue
      const value = values[propertyId] ?? property.defaultValue
      if (value === undefined || value === '' || Array.isArray(value) && value.length === 0) {
        if (property.required) errors.push(`${property.label} est obligatoire.`)
        continue
      }
      try {
        this.assertPropertyValue(property, value, property.label)
      } catch {
        errors.push(`${property.label} ne correspond pas à son type.`)
      }
    }
    return errors
  }

  /** Evaluates one profile condition; absence never satisfies a constraint. */
  public profileConditionMatches(
    property: ProfileProperty,
    value: ProfileValue | undefined,
    condition: ProfileCondition,
  ): boolean {
    if (value === undefined || property.type !== condition.kind) return false
    switch (condition.kind) {
      case 'text': {
        if (typeof value !== 'string') return false
        const equal = this.normalizeText(value) === this.normalizeText(condition.value)
        return condition.operator === 'equals' ? equal : !equal
      }
      case 'number': {
        if (typeof value !== 'number') return false
        switch (condition.operator) {
          case 'equals': return value === condition.value
          case 'not-equals': return value !== condition.value
          case 'less-than': return value < condition.value
          case 'greater-than': return value > condition.value
        }
      }
      case 'choice-one':
      case 'choice-many': {
        const selected = typeof value === 'string' ? [value] : Array.isArray(value) ? value : []
        const matches = condition.choiceIds.some((choiceId) => selected.includes(choiceId))
        return condition.operator === 'is' ? matches : !matches
      }
    }
  }

  /** Resolves one complete visibility list for a BDC, honoring the nearest local override. */
  public profileVisibilityForBdc(document: ProfileVisibilityDocument, bdcId: string): ProfileConstraint | undefined {
    const bdc = document.bdc(bdcId)
    if (bdc === undefined) return undefined
    const pageId = bdc.pageId ?? this.parentPageId(document, bdc)
    const page = pageId === null ? undefined : document.page(pageId)
    const chapterId = page?.chapterId ?? null
    const ancestors = this.parentBdcIds(document, bdc)
    const candidates = document.data.profile.constraints.filter((constraint) => {
      switch (constraint.target.kind) {
        case 'bdc': return constraint.target.id === bdcId || ancestors.includes(constraint.target.id)
        case 'page': return constraint.target.id === pageId
        case 'chapter': return constraint.target.id === chapterId
      }
    })
    const specificity = (constraint: ProfileConstraint): number => {
      switch (constraint.target.kind) {
        case 'chapter': return 1
        case 'page': return 2
        case 'bdc': return constraint.target.id === bdcId
          ? 4
          : 3 + (ancestors.length - ancestors.indexOf(constraint.target.id)) / 100
      }
    }
    return candidates.toSorted((left, right) => specificity(left) - specificity(right)).at(-1)
  }

  /** Returns visibility rules inherited through the chapter path and any local page rule. */
  public profileVisibilityRulesForPage(document: ProfileOrganization, pageId: string): readonly ProfileConstraint[] {
    const page = document.page(pageId)
    const chapter = page?.chapterId === null || page?.chapterId === undefined
      ? undefined
      : document.chapters.find((candidate) => candidate.id === page.chapterId)
    const chapterPath = chapter === undefined
      ? []
      : [...scenarioChapterAncestors(document.data, chapter.id), chapter]
    const chapterRules = chapterPath.flatMap((candidate) => document.data.profile.constraints.filter(
      (constraint) => constraint.target.kind === 'chapter' && constraint.target.id === candidate.id,
    ))
    const pageRule = document.data.profile.constraints.find((constraint) =>
      constraint.target.kind === 'page' && constraint.target.id === pageId)
    return pageRule === undefined ? chapterRules : [...chapterRules, pageRule]
  }

  /** Resolves the page's nearest visibility rule for controls that need one display target. */
  public profileVisibilityForPage(document: LearningDocument, pageId: string): ProfileConstraint | undefined {
    return this.profileVisibilityRulesForPage(document, pageId).at(-1)
  }

  /** Returns every visibility rule inherited by one chapter from its ancestor path. */
  public profileVisibilityRulesForChapter(document: ProfileOrganization, chapterId: string): readonly ProfileConstraint[] {
    const chapter = document.chapters.find((candidate) => candidate.id === chapterId)
    if (chapter === undefined) return []
    const chapterPath = [...scenarioChapterAncestors(document.data, chapter.id), chapter]
    return chapterPath.flatMap((candidate) => document.data.profile.constraints.filter(
      (constraint) => constraint.target.kind === 'chapter' && constraint.target.id === candidate.id,
    ))
  }

  /** Resolves the chapter's nearest visibility rule for the summary editor. */
  public profileVisibilityForChapter(document: LearningDocument, chapterId: string): ProfileConstraint | undefined {
    return this.profileVisibilityRulesForChapter(document, chapterId).at(-1)
  }

  /** Returns whether a profile-locked page can be opened. */
  public pageVisibilityAllowsAccess(
    document: ProfileOrganization,
    pageId: string,
    profileValues: Readonly<Record<string, ProfileValue>>,
  ): boolean {
    const properties = new Map(document.data.profile.properties.map((property) => [property.id, property]))
    return this.profileVisibilityRulesForPage(document, pageId).every((visibility) =>
      this.profileVisibilityMatches(visibility.conditions, properties, profileValues))
  }

  /** Returns whether a profile-locked chapter remains openable from its own summary entry. */
  public chapterVisibilityAllowsAccess(
    document: ProfileOrganization,
    chapterId: string,
    profileValues: Readonly<Record<string, ProfileValue>>,
  ): boolean {
    const properties = new Map(document.data.profile.properties.map((property) => [property.id, property]))
    return this.profileVisibilityRulesForChapter(document, chapterId).every((visibility) =>
      this.profileVisibilityMatches(visibility.conditions, properties, profileValues))
  }

  /** Returns whether one BDC remains visible under the reader's profile values. */
  public bdcMatchesProfile(
    document: ProfileVisibilityDocument,
    bdcId: string,
    profileValues: Readonly<Record<string, ProfileValue>>,
  ): boolean {
    const properties = new Map(document.data.profile.properties.map((property) => [property.id, property]))
    const visibility = this.profileVisibilityForBdc(document, bdcId)
    const bdc = document.bdc(bdcId)
    const pageId = bdc === undefined ? null : bdc.pageId ?? this.parentPageId(document, bdc)
    const page = pageId === null ? undefined : document.page(pageId)
    const chapterVisibility = page === undefined || page.chapterId === null
      ? []
      : this.profileVisibilityRulesForChapter(document, page.chapterId)
    if (chapterVisibility.some((constraint) => constraint.unmetBehavior !== 'lock'
      && !this.profileVisibilityMatches(constraint.conditions, properties, profileValues))) return false
    if (visibility === undefined) return true
    return this.profileVisibilityMatches(visibility.conditions, properties, profileValues)
      || visibility.target.kind !== 'bdc' && visibility.unmetBehavior === 'lock'
  }

  /** Evaluates an ordered condition list with AND precedence over OR. */
  public profileVisibilityMatches(
    conditions: readonly ProfileConditionRow[],
    properties: ReadonlyMap<string, ProfileProperty>,
    profileValues: Readonly<Record<string, ProfileValue>>,
  ): boolean {
    if (conditions.length === 0) return true
    const matches = conditions.map((row) => {
      const property = properties.get(row.propertyId)
      return property !== undefined && this.profileConditionMatches(property, profileValues[row.propertyId], row.condition)
    })
    const orGroups: boolean[] = []
    let andGroup = matches[0] ?? false
    for (let index = 0; index < conditions.length - 1; index += 1) {
      const next = matches[index + 1] ?? false
      if (conditions[index]?.joinWithNext === 'and') {
        andGroup = andGroup && next
      } else {
        orGroups.push(andGroup)
        andGroup = next
      }
    }
    orGroups.push(andGroup)
    return orGroups.some(Boolean)
  }

  /** Detects an explicit chapter dependency cycle and reports its path. */
  public assertNoReadingCycle(
    constraints: readonly ReadingConstraint[],
    chapterOrder: readonly string[],
    previousChapterById?: ReadonlyMap<string, string | undefined>,
  ): void {
    const edges = new Map<string, readonly string[]>()
    for (const constraint of constraints) {
      if (constraint.requirement.kind === 'chapters') {
        edges.set(constraint.target.id, constraint.requirement.chapterIds)
      } else {
        const targetIndex = chapterOrder.indexOf(constraint.target.id)
        const previousChapterId = previousChapterById === undefined
          ? targetIndex > 0 ? chapterOrder[targetIndex - 1] : undefined
          : previousChapterById.get(constraint.target.id)
        if (previousChapterId !== undefined) edges.set(constraint.target.id, [previousChapterId])
      }
    }
    const complete = new Set<string>()
    const path: string[] = []
    const indexes = new Map<string, number>()
    const visit = (chapterId: string): void => {
      const repeatedAt = indexes.get(chapterId)
      if (repeatedAt !== undefined) {
        const cycle = [...path.slice(repeatedAt), chapterId]
        throw new Error(`Cycle de prérequis : ${cycle.join(' → ')}`)
      }
      if (complete.has(chapterId)) return
      indexes.set(chapterId, path.length)
      path.push(chapterId)
      for (const requiredChapterId of edges.get(chapterId) ?? []) visit(requiredChapterId)
      path.pop()
      indexes.delete(chapterId)
      complete.add(chapterId)
    }
    for (const chapterId of edges.keys()) visit(chapterId)
  }

  /** Collects every profile reference of the document, with where each one is used. */
  private collectProfileReferences(source: ProfilePropertyUsageSource): Map<string, string[]> {
    const collector = this.createReferenceCollector()
    collector.addText(source.summary.title, 'titre du Sommaire')
    collector.addText(source.summary.description, 'description du Sommaire')
    for (const chapter of source.chapters) collector.addText(chapter.name, `titre du chapitre ${chapter.id}`)
    for (const page of source.pages) collector.addText(page.name, `titre de la page ${page.id}`)
    for (const bdc of source.bdcs) this.addBdcProfileReferences(bdc, collector.addText, collector.addRichText)
    return collector.references
  }

  /** Projects only the values used by profile-property usage reporting. */
  private profilePropertyUsageSource(document: LearningDocument): ProfilePropertyUsageSource {
    return {
      summary: document.data.summary,
      profile: document.data.profile,
      chapters: document.chapters,
      pages: document.pages,
      bdcs: document.bdcs,
    }
  }

  /** Fails when a text field of this BDC refers to a profile property the profile does not define. */
  public assertBdcProfileReferences(bdc: LearningBdc, properties: readonly ProfileProperty[]): void {
    const collector = this.createReferenceCollector()
    this.addBdcProfileReferences(bdc, collector.addText, collector.addRichText)
    const known = new Set(properties.map((property) => property.id))
    for (const [propertyId, usages] of collector.references) {
      if (!known.has(propertyId)) {
        throw new Error(`Référence à une propriété de profil introuvable : ${propertyId}. Utilisations : ${usages.join(' ; ')}.`)
      }
    }
  }

  /** Builds the functions that record each inline Tiptap profile label and `{{profile:…}}` text reference. */
  private createReferenceCollector(): {
    references: Map<string, string[]>
    addText: (value: AuthoredTextValue, usage: string) => void
    addRichText: (nodes: readonly RichTextNode[], usage: string) => void
  } {
    const references = new Map<string, string[]>()
    const addText = (value: AuthoredTextValue, usage: string): void => {
      if (typeof value !== 'string') {
        addRichText(value.content, usage)
        return
      }
      for (const match of value.matchAll(/\{\{profile:([^{}]+)\}\}/g)) addReference(match[1]!, usage)
    }
    const addReference = (id: string, usage: string): void => {
      const usages = references.get(id) ?? []
      usages.push(usage)
      references.set(id, usages)
    }
    const addRichText = (nodes: readonly RichTextNode[], usage: string): void => {
      for (const node of nodes) {
        if (node.type === 'profileLabel' && typeof node.attrs?.profilePropertyId === 'string') {
          addReference(node.attrs.profilePropertyId, `étiquette dans ${usage}`)
        }
        if (node.type === 'text' && typeof node.text === 'string') addText(node.text, `texte dans ${usage}`)
        if (node.content !== undefined) addRichText(node.content, usage)
      }
    }
    return { references, addText, addRichText }
  }

  /** Collects profile references from every BDC text field exposed by the reader. */
  private addBdcProfileReferences(
    bdc: LearningBdc,
    addText: (value: AuthoredTextValue, usage: string) => void,
    addRichText: (nodes: readonly RichTextNode[], usage: string) => void,
  ): void {
    if (bdc.section !== null) {
      addText(bdc.section.title, `titre de la Section ${bdc.id}`)
      addRichText(bdc.section.content.content, `la Section ${bdc.id}`)
    }
    if (bdc.card != null) {
      for (const field of ['overline', 'title', 'description', 'message', 'note', 'caption'] as const) {
        addText(bdc.card[field], `champ ${field} de la Carte ${bdc.id}`)
      }
    }
    if (bdc.question != null) {
      addText(bdc.question.title, `titre de la Question ${bdc.id}`)
      addText(bdc.question.prompt, `énoncé de la Question ${bdc.id}`)
      if (bdc.question.validationLabel !== undefined) addText(bdc.question.validationLabel, `validation de la Question ${bdc.id}`)
    }
    if (bdc.statisticalGraph != null) {
      const graph = bdc.statisticalGraph
      for (const field of ['overline', 'title', 'categoryAxisLabel', 'seriesAxisLabel', 'editorialText'] as const) {
        addText(graph[field], `champ ${field} du Graphe ${bdc.id}`)
      }
      for (const category of graph.categories) addText(category.label, `catégorie ${category.id} du Graphe ${bdc.id}`)
      for (const series of graph.series) addText(series.label, `série ${series.id} du Graphe ${bdc.id}`)
    }
  }

  /** Produces the usage list that blocks deletion of a referenced profile property. */
  private missingPropertyError(document: LearningDocument, propertyId: string): Error {
    const usages = this.profilePropertyUsages(document, propertyId)
    const detail = usages.length === 0 ? '' : ` Utilisations : ${usages.join(' ; ')}.`
    return new Error(`Modification bloquée : propriété ${propertyId} inconnue.${detail}`)
  }

  /** Converts an unknown validation error into readable text. */
  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
  }

  /** Normalizes text comparisons without changing the saved or displayed value. */
  private normalizeText(value: string): string {
    return value.trim().toLocaleLowerCase()
  }

  /** Checks a property's default against its declared type and choices. */
  private assertPropertyValue(property: ProfileProperty, value: ProfileValue | undefined, label: string): void {
    if (value === undefined) return
    switch (property.type) {
      case 'text':
        if (typeof value !== 'string') throw new Error(`${label} doit être un texte.`)
        return
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${label} doit être un nombre fini.`)
        return
      case 'choice-one':
      case 'choice-many': {
        const values = typeof value === 'string' ? [value] : Array.isArray(value) ? value : null
        if (values === null || property.type === 'choice-one' && values.length > 1) {
          throw new Error(`${label} doit référencer une sélection de choix valide.`)
        }
        const choiceIds = new Set(property.choices.map((choice) => choice.id))
        if (values.some((choiceId) => !choiceIds.has(choiceId))) throw new Error(`${label} référence une option introuvable.`)
      }
    }
  }

  /** Checks that the condition kind and options match the referenced property. */
  private assertCondition(property: ProfileProperty, condition: ProfileCondition): void {
    if (condition.kind !== property.type) throw new Error(`Condition incompatible avec la propriété ${property.name}.`)
    if (condition.kind === 'number' && !Number.isFinite(condition.value)) throw new Error(`Condition numérique invalide : ${property.name}`)
    if (condition.kind === 'choice-one' || condition.kind === 'choice-many') {
      const choiceIds = new Set(property.choices.map((choice) => choice.id))
      if (condition.choiceMode !== 'any' || condition.choiceIds.length === 0
        || condition.choiceIds.some((choiceId) => !choiceIds.has(choiceId))) {
        throw new Error(`Options de condition invalides pour ${property.name}.`)
      }
    }
  }

  /** Checks that one rule target still exists in the project document. */
  private assertTargetExists(target: ProfileConstraint['target'], exists: ProfileTargetExistence): void {
    const found = target.kind === 'chapter' ? exists.chapter(target.id)
      : target.kind === 'page' ? exists.page(target.id)
        : exists.bdc(target.id)
    if (!found) throw new Error(`Cible de contrainte introuvable : ${target.kind} ${target.id}`)
  }

  /** Rejects an empty or repeated identifier in one collection. */
  private assertUniqueIds(ids: readonly string[], label: string): void {
    if (new Set(ids).size !== ids.length || ids.some((id) => id.length === 0)) throw new Error(`Identifiant ${label} vide ou dupliqué.`)
  }

  /** Finds the page that owns an inline or Carousel child BDC. */
  private parentPageId(document: ProfileVisibilityDocument, bdc: LearningBdc): PageId | null {
    let current = bdc
    while (current.parentBdcId !== null) {
      const parent = document.bdc(current.parentBdcId)
      if (parent === undefined) return null
      current = parent
    }
    return current.pageId
  }

  /** Returns parent BDC identifiers in nearest-to-farthest order. */
  private parentBdcIds(document: ProfileVisibilityDocument, bdc: LearningBdc): readonly string[] {
    const ids: string[] = []
    let parentId = bdc.parentBdcId
    while (parentId !== null) {
      ids.push(parentId)
      parentId = document.bdc(parentId)?.parentBdcId ?? null
    }
    return ids
  }

}

export const learningProfileService = new LearningProfileService()
