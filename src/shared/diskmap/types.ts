import type { FileType } from './model.js'

/**
 * A file's type, by its extension alone (docs/diskmap.md §3.3): the scan never opens a file.
 * Nine kinds and other; the hues are for the map, kept low in saturation (§5.4).
 */

const BY_TYPE: Record<Exclude<FileType, 'other'>, string> = {
  video: 'mp4 mkv mov avi wmv webm m4v mpg mpeg ts m2ts flv 3gp',
  image: 'jpg jpeg png gif bmp tif tiff webp heic heif raw cr2 cr3 nef arw dng psd svg ico avif',
  audio: 'wav flac mp3 m4a aac ogg opus wma aiff alac mid',
  archive: 'zip 7z rar tar gz tgz bz2 xz zst iso msi cab nupkg whl jar apk dmg pkg deb rpm',
  code: 'js mjs cjs ts tsx jsx map json py pyc pyd rs go c h cpp hpp cs java kt rb php lua node pack idx wasm o obj lib a pdb class',
  app: 'exe dll so dylib pak asar sys32 msix appx bin ocx',
  doc: 'pdf doc docx xls xlsx ppt pptx odt ods txt md rtf csv epub',
  system: 'sys cat mui etl evtx manifest drv inf',
  'disk image': 'vhdx vhd vmdk qcow2 vdi img',
}

const EXTENSIONS = new Map<string, FileType>(
  Object.entries(BY_TYPE).flatMap(([type, list]) =>
    list.split(' ').map((ext) => [ext, type as FileType] as const),
  ),
)

export function typeOf(name: string): FileType {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return 'other'
  return EXTENSIONS.get(name.slice(dot + 1).toLowerCase()) ?? 'other'
}

/** The hue of each type on the map; other has none (the accent). */
export const TYPE_HUE: Record<FileType, number | null> = {
  video: 300,
  image: 330,
  audio: 270,
  archive: 30,
  code: 130,
  app: 200,
  doc: 55,
  system: 220,
  'disk image': 0,
  other: null,
}
