// The share dialog's sentences with a count. Each form is one whole string, so that a locale can
// translate it as a sentence.

export const checkingAccessText = (count: number) => count === 1
  ? 'Checking access to 1 protected resource…'
  : `Checking access to ${count} protected resources…`

export const canOpenAllText = (count: number) => count === 1
  ? 'Can open all 1 protected resource'
  : `Can open all ${count} protected resources`

export const unverifiedAccessText = (count: number) => count === 1
  ? 'Couldn’t verify access to 1 protected resource'
  : `Couldn’t verify access to ${count} protected resources`

export const unverifiedTheirAccessText = (count: number) => count === 1
  ? 'Couldn’t verify their access to 1 protected resource.'
  : `Couldn’t verify their access to ${count} protected resources.`

export const loseAccessThroughPersonText = (count: number, name: string) => count === 1
  ? `1 other person loses access through ${name}. Keep anyone?`
  : `${count} other people lose access through ${name}. Keep anyone?`

export const loseAccessThroughYourLinkText = (count: number) => count === 1
  ? '1 person loses access through your link. Keep anyone?'
  : `${count} people lose access through your link. Keep anyone?`

export const loseAccessThroughThisLinkText = (count: number) => count === 1
  ? '1 person loses access through this link. Keep anyone?'
  : `${count} people lose access through this link. Keep anyone?`
