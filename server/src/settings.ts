export function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

export function secret(name: string): string {
  const value = required(name)
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error(`${name} must be 32 random bytes encoded as hex`)
  return value
}
