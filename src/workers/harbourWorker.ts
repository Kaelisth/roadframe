import { make,buffers,type Job } from '../visuals/harbour/fabrication'

self.onmessage=(event:MessageEvent<Job>)=>{
  const {part}=event.data
  try{
    const value=make(event.data)
    self.postMessage({part,value},{transfer:buffers(value)})
  }catch{
    self.postMessage({part})
  }
}
