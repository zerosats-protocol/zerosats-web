export class SnapshotUpdateGuard {
  private revision = 0;

  capture(): number {
    return this.revision;
  }

  invalidate(): number {
    this.revision += 1;
    return this.revision;
  }

  isCurrent(revision: number): boolean {
    return revision === this.revision;
  }
}
