# Rive core

The shared core declares the `.riv` format to the engine (`RIVE_FORMAT`, part
of `RIVE_ENGINE`): the player preloads each document a scene references and
releases it when its cache drops it. It provides the `rive` document host used
by attached Rive components.

```ts
import { CodPlay } from 'codplay'
import { RIVE_ENGINE } from '@codplay/component-v2'

const codplay = new CodPlay({ engine: RIVE_ENGINE })

const story = {
  id: 'main',
  persos: [
    {
      id: 'avatar',
      type: 'rive',
      initial: {
        src: '/avatars/guide.riv',
        artboard: 'Guide',
        move: '@root',
      },
    },
  ],
}
```

Attach the separate [state machine](../state-machine/README.md) or
[ViewModel](../view-model/README.md) component to `avatar` to control it.
