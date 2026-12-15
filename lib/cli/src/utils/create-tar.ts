import { create } from 'tar'
import { minimatch } from 'minimatch'

export function createTar(folder: string, excludeList: string[]) {
  console.log(folder)
  return create(
    {
      gzip: true,
      file: `${folder}/ethereal_nexus.tar.gz`,
      filter: (path) => {
        const relativePath = path.replace(/^\.\//, '')
        for (const exclude of excludeList) {
          if (minimatch(path, exclude) || minimatch(relativePath, exclude)) {
            return false
          }
        }
        return true
      },
      cwd: `${folder}/`,
    },
    ['.']
  )
}
