import { make,type Survey } from '../visuals/atlantic/survey'
import { buffers,type Job } from '../visuals/assembly'

self.onmessage=(event:MessageEvent<Job<Survey>>)=>{
  const {part}=event.data
  try{
    const value=make(event.data)
    self.postMessage({part,value},{transfer:buffers(value)})
  }catch{
    self.postMessage({part})
  }
}
