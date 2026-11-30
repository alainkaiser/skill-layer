import { Fragment } from 'react'

/** Lets long paths and sources wrap after a slash instead of mid-word. */
export function Path({ value }: { value: string }) {
  const parts = value.split('/')
  return parts.map((part, index) => (
    <Fragment key={parts.slice(0, index + 1).join('/')}>
      {part}
      {index < parts.length - 1 && (
        <>
          /<wbr />
        </>
      )}
    </Fragment>
  ))
}
