import WorkerFactory from '../../workers/harbourWorker.ts?worker&inline'
import { AssemblyLine } from '../assembly'
import { make,type Part } from './fabrication'

export class Paddock extends AssemblyLine<Part> {
  constructor(){super(()=>new WorkerFactory(),make)}
}
