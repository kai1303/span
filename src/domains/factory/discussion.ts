// The server checkpoints usage before ending the stream. Keep the composer
// pending until the board (including its revision headers) has been reloaded.
export async function* discussionStream<T>(stream: AsyncIterable<T>, refresh: () => Promise<unknown>) {
  try {
    yield* stream
  } finally {
    await refresh()
  }
}
