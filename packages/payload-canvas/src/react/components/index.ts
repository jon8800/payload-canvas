import { withBlockShape, withClientLinks, withLinkComponent } from '../render/marks'
import type { BlockComponents } from '../render/types'
import { builtinComponents } from './builtins'
import { SectionRef } from './builtins/SectionRef'
import { Button } from './Button'
import { CollectionList } from './CollectionList'
import { Container } from './Container'
import { Divider } from './Divider'
import { Field } from './Field'
import { Heading } from './Heading'
import { Image } from './Image'
import { Link } from './Link'
import { List, ListItem } from './List'
// The menu's JavaScript loads only on pages that render a menu.
import { AbTestCanvas, AbVariantCanvas, Menu } from './lazy'
import { RichText } from './RichText'
import { Text } from './Text'
import { Video } from './Video'

export const defaultComponents: BlockComponents = {
  // Tabs, carousel, accordion, … The interactive ones load their JavaScript only on pages that show them.
  ...builtinComponents(),
  stack: Container,
  grid: Container,
  heading: Heading,
  text: Text,
  richText: RichText,
  image: Image,
  // They render links with RenderLayout's `linkComponent` (for example `next/link`). The menu (and
  // the collection list's page links) are client components: they get `clientLinks` and render
  // `next/link` themselves.
  button: withLinkComponent(Button),
  link: withLinkComponent(Link),
  menu: withBlockShape(withClientLinks(Menu)),
  list: List,
  listItem: ListItem,
  divider: Divider,
  video: Video,
  field: Field,
  // Its page links navigate on the client with `clientLinks` (a client `Pager`).
  collectionList: withClientLinks(CollectionList),
  // A repeat wraps its rows the same way.
  repeat: CollectionList,
  // The live saved section block: the plugin adds its definition when saved sections are on.
  sectionRef: SectionRef,
  // A/B tests on the canvas. The site renders them in `RenderLayout` itself.
  abTest: AbTestCanvas,
  abVariant: AbVariantCanvas,
}
