import { MediaCatalogue } from '../../../src/app/media/media-catalogue'

/** A catalogue whose server holds no media and no analysis, for the tests that only need one to exist. */
export function emptyCatalogue(): MediaCatalogue {
  return new MediaCatalogue({
    fetch: async (input) => String(input).startsWith('/api/media-analysis/') ? Response.json({ analysis: null }) : Response.json({ media: [] }),
    readSize: async () => null,
    ensureSceneSaved: async () => undefined,
  })
}
