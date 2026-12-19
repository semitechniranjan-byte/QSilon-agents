# QSilon Voice AI Demo — Features & Technical Overview

## 1. Demo ka short description

Yeh demo browser se direct AI voice agent se baat karne ka complete experience hai.
User microphone on karta hai, bolta hai, aur agent live reply deta hai. Demo phone
number ya carrier ke bina browser mein chal sakta hai.

Demo ka main focus:

- Natural two-way voice conversation
- Real-time speech recognition
- AI-generated replies
- Real-time spoken responses
- Same agent script, voice, and call logic jo real phone calls mein use hoti hai

## 2. Important status: Pipecat Live

**Pipecat Live ya Pipecat framework is demo mein use nahi hua hai.**

Voice pipeline manually/custom-built hai:

- Browser microphone capture
- WebSocket audio transport
- Deepgram streaming STT
- LLM-based conversation
- Cartesia streaming TTS
- Custom call handler, VAD, barge-in, silence handling, scoring, and session storage

Isliye demo presentation mein **Pipecat Live** ka naam use na karein. Yeh
**custom-built FastAPI + WebSocket voice pipeline** hai.

## 3. Demo architecture

```text
Browser Microphone
       |
       | 16 kHz PCM16 audio over WebSocket
       v
FastAPI /browser-stream
       |
       v
Custom CallHandler
       |
       +--> Deepgram Streaming STT
       |
       +--> LLM / AI Brain
       |
       +--> Cartesia Streaming TTS
       |
       v
Browser Speaker
```

Demo browser aur real phone call dono ek hi core `CallHandler` use karte hain.
Browser call mein carrier nahi hota, isliye audio browser WebSocket ke through
jata hai. Real call mein Vobiz/Twilio/Plivo/Exotel audio stream use hoti hai.

## 4. Browser voice demo features

### 4.1 Direct browser-to-agent conversation

- User browser mein "Start the call" click karta hai.
- Browser microphone permission mangta hai.
- User bolta hai aur agent voice mein reply deta hai.
- Phone number, SIP, carrier, ya mobile app ki zarurat nahi.

### 4.2 16 kHz real-time audio

- Browser audio ko 16 kHz sample rate par capture kiya jata hai.
- Audio PCM16 format mein convert hota hai.
- Raw audio WebSocket ke through backend ko bheja jata hai.
- Agent response audio browser mein play hoti hai.

### 4.3 AudioWorklet-based microphone capture

Mic capture `AudioWorklet` se hoti hai, deprecated `ScriptProcessor` se nahi.

Fayda:

- Main browser thread par unnecessary processing nahi hoti.
- UI repaint ya garbage collection ke कारण audio gaps kam hote hain.
- Caller ke speech ka capture comparatively smooth rehta hai.

### 4.4 Noise suppression control

Demo mein optional browser-side noise suppression available hai:

- Box unticked: browser noise suppression off; agent ke own noise handling ko test
  kar sakte hain.
- Box ticked: browser background noise cleanup on.

Echo cancellation always on rehti hai, taaki agent apni hi voice speakers se sun kar
barge-in na kare.

### 4.5 Live microphone level meter

- User bolte waqt live input level meter dikhata hai.
- Isse user ko pata rehta hai ki microphone active hai aur audio aa raha hai.
- Call end hone par meter reset ho jata hai.

### 4.6 Start, end, and automatic cleanup

- Start/End call button available hai.
- Call end hone par microphone tracks stop hote hain.
- WebSocket close hota hai.
- Audio context close hota hai.
- Server session finalize hota hai.
- Browser tab close hone par active call cleanup hota hai.

### 4.7 Agent sign-off handling

Agent "goodbye" bolta hai to browser microphone band ho jata hai, lekin already
scheduled goodbye audio poora play hota hai. Isse sign-off cut nahi hota.

## 5. Voice AI pipeline features

### 5.1 Live streaming speech-to-text

- Deepgram streaming STT use hoti hai.
- Caller ke bolte hi audio STT ko stream hota hai.
- Final transcript ke baad agent response generate hoti hai.
- Confidence-based transcript filtering use hoti hai.
- Short noise/filler words jaise "hmm", "haan", "uh", "ok" ko unnecessary LLM turn
  mein bhejne se roka jata hai.

### 5.2 Custom AI conversation brain

- Agent prompt/template server-side resolve hota hai.
- Use case aur language ke according script choose hota hai.
- Script placeholders jaise `{CUSTOMER_NAME}` fill kiye ja sakte hain.
- Agent selected use case, language, and customer details ke basis par reply deta hai.
- Current production configuration Gemini-compatible LLM use karti hai; backup
  model/hedge bhi configured hai.

### 5.3 Primary + backup LLM hedge

- Primary model reply generate karta hai.
- Slow primary response ke case mein backup model parallel start ho sakta hai.
- Jo model pehle usable reply deta hai, wahi answer use hota hai.
- Isse slow model ke कारण caller ko long silence nahi sunna padta.
- Dono models fail hone par controlled fallback line bol di jati hai.

### 5.4 Streaming reply generation

LLM ka full answer wait karne ke bajay reply stream hoti hai:

- Finished sentence milte hi TTS ko bhej diya jata hai.
- Agent response ke baaki text generate hone ka wait nahi karna padta.
- Caller ko faster first response milta hai.

### 5.5 Streaming text-to-speech

- Cartesia TTS use hoti hai.
- AI reply ko voice audio mein convert kiya jata hai.
- TTS audio chunks browser ko stream kiye jate hain.
- Repeated/common lines ke liye audio cache available hai.
- Browser audio chunks schedule karke smooth playback karta hai.

### 5.6 Barge-in / interruption

Caller agent bolte waqt bolna start kare to agent speech interrupt ho sakti hai.

- Caller speech detect hone par current playback clear hota hai.
- Agent caller ki baat sun kar nayi reply generate karta hai.
- Echo/grace handling se agent apni own voice ko caller speech samajh kar baar-baar
  interrupt nahi karta.

### 5.7 Background-noise handling

Har call ke start par ambient noise floor measure hota hai.

- Fixed threshold ke bajay per-call dynamic threshold use hota hai.
- Quiet caller aur noisy room dono ko handle karne ke liye threshold adjust hota hai.
- Noise transcripts aur carrier announcements filter kiye jate hain.
- Very low-confidence transcripts LLM tak nahi pahunchte.

### 5.8 Silence nudge and graceful exit

- Caller kuch der chup rahe to agent polite nudge deta hai.
- Repeated silence par agent graceful sign-off bol sakta hai.
- Sign-off marker detect hone par call end ho jata hai.
- End call ke baad session summary/disposition create hota hai.

### 5.9 Interruption recovery

Agent mid-speech interrupt ho jaye aur caller ka word STT mein clear na aaye to
system "Ji, boliye?" jaisi recovery line de sakta hai.

Isse line silent rehne ke bajay caller ko continue karne ka chance milta hai.

## 6. Script, use-case, and language features

### 6.1 Per-use-case scripts

Single demo multiple use cases ke liye configure kiya ja sakta hai:

- EMI / collections
- Real estate
- E-commerce delivery confirmation
- Salon / appointment
- Custom use case

Har use case ke liye prompt, greeting, language, and voice configure ki ja sakti hai.

### 6.2 Per-language configuration

- Hindi aur English support available hai.
- Template ke according language-specific prompt/greeting use hota hai.
- Language-specific voice and STT settings apply ki ja sakti hain.
- Demo UI configured use cases aur languages dikhata hai.

### 6.3 Dynamic placeholders

Script mein placeholders use kiye ja sakte hain:

- Customer name
- Amount
- Due date
- Project/property name
- Company name
- Callback number
- Any configured custom field

Demo UI sirf script ke required placeholders ke input fields dikhata hai.

### 6.4 Voice profile selection

Template ke according voice profile select ho sakta hai:

- Voice ID
- TTS model
- Language
- Agent persona

## 7. Demo security and access

### 7.1 Signed demo links

Backend `/browser-demo/link` se signed demo URL bana sakta hai.

- Link expiry configurable hoti hai.
- Use case aur language link mein pass ki ja sakti hai.
- Demo page API key expose nahi karti.
- Credential first WebSocket message mein bheja jata hai.

### 7.2 Credential security

API key/token WebSocket URL query string mein nahi bheja jata.

Kyun:

- Server access logs query string print kar sakte hain.
- Browser history/proxies URL store kar sakte hain.
- First WebSocket message mein credential bhejna safer hai.

### 7.3 Authentication and roles

Admin console authentication available hai:

- Admin: full access and full phone numbers
- Operator: restricted access, masked phone numbers
- API key protection for protected endpoints

## 8. Session, transcript, and post-call features

### 8.1 Call session creation

Har browser demo call ke liye server-side session create hota hai.

Session mein stored hota hai:

- Session ID
- Start/end time
- Provider/source
- Use case
- Language
- Call status
- Customer details

### 8.2 Conversation transcript

Caller aur agent ke messages record hote hain:

- User speech transcript
- Agent reply
- Greeting
- Message timestamps

### 8.3 Post-call analysis

Call end hone ke baad AI call ko analyze kar sakta hai:

- Outcome/disposition code
- Customer cooperation
- Promise date/time
- Promise amount
- Call summary
- Next action

### 8.4 Outcome-based suppression

Certain outcomes par number do-not-call list mein automatically add ho sakta hai:

- Wrong number
- Death
- Legal threat
- Fraud
- Suicide threat

### 8.5 Re-call / recall

Past session ko same script ke saath dobara call karne ka support hai.

- Single session recall
- Filtered batch recall
- Do-not-call skip
- Calling-hours check
- Concurrency limit

## 9. Admin console features

Frontend React/Vite admin console mein available modules:

### 9.1 Dashboard

- Outcome tiles and counts
- Outcome shares
- Promise tracking: overdue/today/tomorrow
- Date range filtering
- Call button for promise follow-up
- Admin phone-number copy action

### 9.2 Conversations / Sessions

- Call/session list
- Search and filters
- Transcript view
- Call status and disposition
- Single-call recall
- Batch recall
- Session details

### 9.3 Test Call / Browser Call

- Use case selection
- Language selection
- Required placeholder fields
- Browser mic call
- Live call status
- Session ID
- End call

### 9.4 Templates / Agents

- Prompt templates
- Greeting text
- Use-case/language configuration
- Voice profiles
- Agent configuration
- Placeholder discovery

### 9.5 Call Lists / Datasheets

- Excel/CSV upload
- Header-to-placeholder mapping
- List format creation/edit/delete
- First 10-row preview
- Field discovery
- Row filters
- Filter count before call
- Export with latest result and attempt history

### 9.6 Auto Dialer / Campaigns

- Bulk call run
- 5 concurrent calls
- Pause / Resume / Stop
- Rerun
- Scheduled runs
- Retry gap and maximum attempts
- Calling-hours check
- Do-not-call check
- Per-row attempt tracking

### 9.7 Reports and Analytics

- CSV report export
- Campaign or single-call report
- Outcome shares
- Calls per day
- Promise rate
- Language distribution
- Call and execution summary

### 9.8 Settings and Configuration

- App settings
- LLM provider/model
- Calling hours
- Greeting delay
- Voice/provider configuration
- Logs and health status

## 10. Telephony integrations

Voice agent real phone calls ke liye multiple providers ke saath wired hai:

- **Vobiz** — current primary India telephony provider
- **Twilio**
- **Plivo**
- **Exotel**

Browser demo ke liye carrier integration required nahi hai.

Real call flow:

```text
Customer Phone
    -> Telephony Provider
    -> FastAPI webhook
    -> Bidirectional audio WebSocket
    -> Same CallHandler
    -> STT -> LLM -> TTS
```

## 11. Current production stack

Current production design ke according:

- **Telephony:** Vobiz
- **STT:** Deepgram streaming
- **Primary LLM:** Gemini-compatible endpoint
- **Backup LLM:** Groq
- **TTS:** Cartesia
- **Database:** MongoDB Atlas
- **Backend:** FastAPI
- **Frontend:** React/Vite
- **Hosting:** Render

Provider/model settings environment ya admin settings ke through change ho sakte hain.

## 12. Demo mein kya clearly sayna hai

Presentation mein ye points use karein:

- "Yeh custom-built Voice AI demo hai."
- "Browser se direct real-time conversation possible hai."
- "Same call engine real telephony calls ke liye bhi use hota hai."
- "Deepgram live STT, LLM reasoning, and Cartesia TTS integrated hain."
- "Barge-in, noise handling, silence recovery, and call scoring implemented hain."
- "Pipecat Live is demo mein use nahi hua."

## 13. Demo mein kya claim nahi karna hai

Avoid these claims:

- "Pipecat Live se built hai" — false
- "Every feature production-tested hai" — all features code mein hain, but every
  feature ka real production validation alag ho sakta hai.
- "Zero latency" — false
- "100% noise-free" — false
- "No external provider needed" — STT/TTS/LLM providers still required
- "Browser call carrier-free means no backend cost" — backend/provider usage still
  applies

## 14. Demo run sequence

Best demo flow:

1. Browser call page open karein.
2. Use case aur language select karein.
3. Required customer details fill karein.
4. "Start the call" click karein.
5. Headphones use karein.
6. Agent greeting sunen.
7. Normal answer dein.
8. Agent bolte waqt interrupt karke barge-in dikhayein.
9. Thodi silence rakhein aur silence nudge dikhayein.
10. Call end karein.
11. Admin console mein session/transcript/disposition dikhayein.

## 15. One-line product summary

**QSilon Voice AI ek custom-built, real-time conversational voice agent platform hai
jisme browser demo, live STT, AI reasoning, streaming TTS, barge-in, noise handling,
call scoring, campaigns, call lists, analytics, and telephony integrations available
hain — aur is demo mein Pipecat Live use nahi hua hai.**

## 16. Pipecat — major features and latency

### 16.1 Pipecat kya hai

Pipecat ek open-source Python framework hai jo voice aur multimodal AI agents ke
liye real-time pipeline orchestration deta hai. Yeh AI providers, transports,
audio/video processing, aur application lifecycle ko manage karta hai.

Pipecat framework BSD-2 license ke under available hai. User apni choice ke
STT, LLM, TTS, transport, aur hosting provider use kar sakta hai.

### 16.2 Pipecat ke major features

#### Pipeline and frame architecture

- Frame-based real-time processing
- Specialized frame processors
- Audio, text, video, and control frames
- Modular pipeline construction
- Downstream and upstream frame flow
- Parallel processing: LLM ke baad ke text ko TTS mein bheja ja sakta hai jab
  LLM abhi bhi response generate kar raha ho
- Custom processors aur application-specific logic

#### Voice AI pipeline

- Streaming speech-to-text
- Streaming LLM response generation
- Streaming text-to-speech
- Conversation context aggregation
- Conversation history management
- STT -> LLM -> TTS orchestration
- Real-time audio input/output
- Text and audio output support

#### Transport support

Pipecat multiple transport types support karta hai:

- Daily / WebRTC
- LiveKit WebRTC
- SmallWebRTC peer-to-peer
- FastAPI WebSocket
- Generic WebSocket
- Twilio, Telnyx, Plivo, and Exotel telephony serialization
- Beyond Presence, HeyGen, LemonSlice, and Tavus avatar transports
- Media over QUIC
- WhatsApp voice calls

Transport modular hai. Same bot logic ko browser, mobile, phone, ya custom
WebSocket connection ke saath connect kiya ja sakta hai.

#### Real-time conversation behavior

- Turn detection
- Smart Turn support
- Barge-in / interruption handling
- Interruption-aware playback
- User and assistant context aggregation
- Silence and timing control
- VAD integration
- Echo/noise handling can be implemented through processors and transports
- Audio timestamping and playback management

#### AI provider integrations

- 150+ AI service integrations ka documented ecosystem
- STT providers
- LLM providers
- TTS providers
- Realtime AI APIs
- Vision and image/video services
- Avatar services
- Provider swapping without changing core pipeline logic

#### Multimodal and advanced agent features

- Voice, video, images, and text
- Tool/function calling
- Multi-agent systems
- Agent handoff
- Parallel job coordination
- Distributed agents on a shared bus
- Coordinator agents without their own pipeline
- Backend LLM plus conversational LLM patterns
- Live UI/data updates from agents

#### Client and deployment features

- JavaScript client SDK
- React client SDK
- React Native client SDK
- iOS client SDK
- Android client SDK
- C++ client SDK
- Pipecat Cloud managed hosting
- Self-hosted deployment
- Logging and error handling
- Scaling and lifecycle considerations
- Optional extras per transport/service

### 16.3 Pipecat latency

Official Pipecat documentation ke according, typical voice interaction
round-trip **500-800ms** hota hai. Yeh Pipecat ka documented typical range hai,
fixed guarantee nahi.

Actual latency depends on:

- STT provider and region
- LLM provider/model
- TTS provider and region
- Network route
- Transport type: WebRTC vs WebSocket
- Audio chunk size
- Turn detection/end-of-speech timing
- Prompt size and response length
- Server location
- Concurrent calls and infrastructure load

Pipecat pipeline ke andar streaming se first response faster mil sakta hai,
kyunki full reply complete hone ka wait nahi karna padta. Har finished sentence
TTS mein ja sakti hai while LLM baaki text generate kar raha ho.

### 16.4 QSilon demo latency status

Current browser demo ke liye actual browser-to-agent latency benchmark project
mein recorded nahi hai. Isliye browser demo ke liye fixed latency claim nahi karna
chahiye.

Project handover mein real phone-call reference:

- Measured range: **688-845ms**
- Newer change ke baad expected: **400-500ms**
- 400-500ms target handover mein **not yet confirmed** tha

Ye numbers current browser demo benchmark nahi hain. Demo ke liye actual
measurement chahiye:

- Caller speech end -> STT final transcript
- STT final -> first LLM token
- First LLM token -> first TTS audio
- First TTS audio -> browser speaker playback
- Complete caller-to-agent round trip

### 16.5 Pipecat use karne ka result

Pipecat use karne par framework-level orchestration milta hai, but:

- Pipecat automatically zero-latency nahi banata
- Provider/network latency remains
- Turn detection, VAD, and interruption behavior still need tuning
- Production scaling and observability still need configuration
- Every provider integration requires its own credentials and limits

## 17. Pipecat vs LiveKit difference

### 17.1 Simple comparison

| Area | Pipecat | LiveKit Agents |
|---|---|---|
| Main identity | Open-source Python voice/multimodal AI pipeline framework | Realtime communication platform plus open-source Agents SDK |
| Core job | STT -> LLM -> TTS pipeline orchestration | Agent as a realtime participant in LiveKit rooms |
| Transport | Multiple transports: WebRTC, WebSocket, telephony, LiveKit, etc. | WebRTC-first rooms, SIP/telephony support |
| Browser media | Client SDKs and transport options | LiveKit WebRTC rooms and frontend SDK ecosystem |
| Network resilience | WebRTC transport offers packet-loss/jitter resilience; WebSocket is less resilient | WebRTC is core; designed for unstable networks |
| Agent lifecycle | Pipeline workers, WorkerRunner, Pipecat Cloud or self-host | Agent server, dispatch, jobs, load balancing, Kubernetes |
| Provider integrations | 150+ documented AI service integrations | Plugins for many major providers plus LiveKit Inference |
| Multimodal | Voice, video, image, text, avatars | Voice, video, text, vision, avatars |
| Turn detection | Transport/user-turn strategies, Smart Turn, custom processors | Built-in/custom turn detection models |
| Multi-agent | Worker bus, handoff, job coordination, distributed agents | Agent sessions/tasks/groups/workflows/handoffs |
| Deployment | Pipecat Cloud or self-host | LiveKit Cloud or custom/self-hosted server |
| Language | Python framework; client SDKs in multiple languages | Python and Node.js Agents SDK |
| License | BSD-2 for the framework | Apache 2.0 for LiveKit Agents ecosystem |
| Typical latency | Official docs: 500-800ms typical round trip | No universal fixed latency number; depends on network/provider/model |

### 17.2 Pipecat vs LiveKit: conceptual difference

**Pipecat** pipeline orchestration par focus karta hai. Aap processor chain
define karte hain:

```text
Transport -> STT -> Context -> LLM -> TTS -> Transport
```

**LiveKit Agents** agent ko LiveKit room ka full realtime participant banata hai.
Agent room se media receive karta hai, AI pipeline run karta hai, aur output room
mein publish karta hai.

Isliye LiveKit "only a transport" nahi hai. Yeh communication infrastructure,
room lifecycle, WebRTC media, agent server orchestration, and model plugins
provide karta hai.

### 17.3 Pipecat can use LiveKit

Pipecat itself LiveKit transport support karta hai. Iska matlab:

- Pipecat pipeline ka transport LiveKit WebRTC ho sakta hai.
- Pipecat pipeline logic aur LiveKit media infrastructure dono combine ho sakte hain.
- Pipecat ko LiveKit ke alternative ke roop mein use karna mandatory nahi hai.

Decision:

- Pipecat-only/transport-flexible architecture: if you want pipeline modularity
  and many transport/provider choices.
- LiveKit-first architecture: if rooms, WebRTC reliability, SIP/telephony,
  agent server lifecycle, and built-in orchestration are primary.
- Pipecat + LiveKit transport: if you want Pipecat pipeline plus LiveKit's
  real-time room/media infrastructure.

### 17.4 QSilon ke liye practical recommendation

Current QSilon custom pipeline:

- FastAPI + WebSocket
- Custom `CallHandler`
- Deepgram STT
- Gemini/Groq LLM
- Cartesia TTS
- Vobiz/other telephony

Is architecture ko LiveKit framework mein migrate karne ki zarurat nahi hai.
Migration useful ho sakti hai if:

- Browser call reliability improved through native WebRTC
- Mobile/browser frontend SDK support required
- LiveKit room lifecycle and agent server orchestration required
- SIP/telephony integration simplified
- Built-in observability/tracing and load balancing required
- Multi-agent handoff/workflow becomes a major requirement

Migration unnecessary or low-priority ho sakti hai if:

- Current FastAPI/WebSocket pipeline stable hai
- Vobiz telephony flow already working hai
- Existing call scoring/campaign/datasheet platform is the main product
- Team wants to avoid a new room/server architecture
- Existing custom behavior is already tuned and measured

### 17.5 Official reference links

- Pipecat documentation: https://docs.pipecat.ai/
- Pipecat introduction: https://docs.pipecat.ai/pipecat/get-started/introduction.md
- Pipecat core concepts: https://docs.pipecat.ai/pipecat/learn/overview.md
- Pipecat transports: https://docs.pipecat.ai/pipecat/learn/transports.md
- Pipecat supported services: https://docs.pipecat.ai/api-reference/server/services/supported-services.md
- LiveKit Agents: https://docs.livekit.io/agents/
- LiveKit Agents build guide: https://docs.livekit.io/agents/build.md
- LiveKit telephony: https://docs.livekit.io/agents/start/telephony.md
