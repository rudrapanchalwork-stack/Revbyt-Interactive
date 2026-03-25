import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// ---- DOM Elements ----
const playBtn = document.getElementById('play-btn');
const audioElement = document.getElementById('audio-element');
const trackName = document.getElementById('track-name');
const statusText = document.querySelector('.status');
const controlsContainer = document.querySelector('.controls-container');
const speedReadout = document.getElementById('speed-readout');

const oldError = console.error;
console.error = function(...args) {
    statusText.textContent = "CRASH: " + String(args[0]).substring(0, 40) + "...";
    statusText.style.color = "red";
    statusText.style.fontSize = "1rem";
    statusText.style.width = "100%";
    statusText.style.wordWrap = "break-word";
    oldError.apply(console, args);
};

audioElement.src = 'track.mp3';
audioElement.loop = true;
audioElement.preservesPitch = true; 
audioElement.load();

// ---- State & Interaction Logic ----
let isPlaying = false;
let isClicking = false;
let currentSpeed = 1.0;
let globalTime = 0.0;
let mouseX = 0; let mouseY = 0;

let currentSequence = 0; // 0=Rick, 1=Blob, 2=Octagrams
let isFading = false;
let transitionProgress = 0.0;

document.addEventListener('mousemove', (e) => {
    mouseX = (e.clientX / window.innerWidth) * 2 - 1;
    mouseY = -(e.clientY / window.innerHeight) * 2 + 1;
});
document.addEventListener('mousedown', () => isClicking = true);
document.addEventListener('mouseup', () => isClicking = false);
document.addEventListener('touchstart', (e) => {
    isClicking = true;
    if(e.touches.length > 0) {
        mouseX = (e.touches[0].clientX / window.innerWidth) * 2 - 1;
        mouseY = -(e.touches[0].clientY / window.innerHeight) * 2 + 1;
    }
});
document.addEventListener('touchend', () => isClicking = false);
document.addEventListener('touchmove', (e) => {
    if(e.touches.length > 0) {
        mouseX = (e.touches[0].clientX / window.innerWidth) * 2 - 1;
        mouseY = -(e.touches[0].clientY / window.innerHeight) * 2 + 1;
    }
});

playBtn.addEventListener('click', (e) => {
    e.stopPropagation(); 
    if (isPlaying) {
        audioElement.pause();
        playBtn.textContent = "[ ESTABLISH_UPLINK ]";
        statusText.textContent = "SYS: PAUSED";
        controlsContainer.classList.remove('fade-out');
    } else {
        audioElement.play().catch((e) => trackName.textContent = `ERROR: track.mp3 NOT FOUND`);
        playBtn.textContent = "[ SEVER_UPLINK ]";
        statusText.textContent = "SYS: ACTIVE";
        trackName.textContent = `TRACK_LOADED // GLOBAL_STREAM`;
        controlsContainer.classList.add('fade-out');
        
        // Start the fade sequence out of Rick Shader to Blob Shader
        if (currentSequence === 0 && !isFading) {
            isFading = true;
            transitionProgress = 0.0;
            currentSequence = 1;
            quadB.visible = true; // Blob becomes visible during transition
        }
    }
    isPlaying = !isPlaying;
});

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
camera.position.z = 1;

const renderer = new THREE.WebGLRenderer({ antialias: false });

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);

// FULLSCREEN FIX
document.body.style.margin = "0";
document.body.style.padding = "0";
document.body.style.overflow = "hidden";

renderer.domElement.style.position = "fixed";
renderer.domElement.style.top = "0";
renderer.domElement.style.left = "0";
renderer.domElement.style.width = "100vw";
renderer.domElement.style.height = "100vh";

document.body.insertBefore(renderer.domElement, document.body.firstChild);

const geometry = new THREE.PlaneGeometry(2, 2);

// --- SCENE 1: RICK (IDLE) ---
const rickMaterial = new THREE.ShaderMaterial({
    uniforms: {
        iTime: { value: 0.0 }, iResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        iMouse: { value: new THREE.Vector2(0, 0) }, iSpeedLevel: { value: 0.0 }, 
        uOpacity: { value: 1.0 }, uZoom: { value: 1.0 }
    },
    transparent: true, blending: THREE.NormalBlending, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position, 1.0); }`,
    fragmentShader: `
        precision highp float;
        uniform float iTime; uniform vec2 iResolution; uniform vec2 iMouse;
        uniform float iSpeedLevel; uniform float uOpacity; uniform float uZoom;

        vec2 rotateAt(vec2 p, float angle, vec2 origin) {
            float s = sin(angle), c = cos(angle); return (p-origin)*mat2( c, -s, s, c ) + origin;
        }
        float rmap(float value, float inMin, float inMax, float outMin, float outMax) {
          value = clamp(value, inMin, inMax); return outMin + (outMax - outMin) * (value - inMin) / (inMax - inMin);
        }

        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float noise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p); vec2 u = f*f*(3.0-2.0*f);
            return mix( mix( hash( i + vec2(0.0,0.0) ), hash( i + vec2(1.0,0.0) ), u.x),
                        mix( hash( i + vec2(0.0,1.0) ), hash( i + vec2(1.0,1.0) ), u.x), u.y);
        }

        vec2 warp(vec2 p, float scale, float strength) {
            float offsetX = noise(p * scale + vec2(0.0, 100.0)); float offsetY = noise(p * scale + vec2(100.0, 0.0));
            return p + vec2(offsetX, offsetY) * strength;
        }
        float bezier(vec2 p, vec2 v0, vec2 v1, vec2 v2) {
            vec2 i = v0 - v2; vec2 j = v2 - v1; vec2 k = v1 - v0; vec2 w = j-k;
            v0-= p; v1-= p; v2-= p;
            float x = v0.x*v2.y-v0.y*v2.x; float y = v1.x*v0.y-v1.y*v0.x; float z = v2.x*v1.y-v2.y*v1.x;
            vec2 s = 2.0*(y*j+z*k)-x*i; float r = (y*z-x*x*0.25)/dot(s,s);
            float t = clamp((0.5*x+y+r*dot(s,w))/(x+y+z),0.0,1.0);
            vec2 d = v0+t*(k+k+t*w); return length(d);
        }
        float parabola(vec2 pos, float k) {
            pos.x = abs(pos.x); float ik = 1.0/k; float p = ik*(pos.y - 0.5*ik)/3.0; float q = 0.25*ik*ik*pos.x;
            float h = q*q - p*p*p; float r = sqrt(abs(h));
            float x = (h>0.0) ? pow(q+r,1.0/3.0) - pow(abs(q-r),1.0/3.0)*sign(r-q) : 2.0*cos(atan(r,q)/3.0)*sqrt(p);
            return length(pos-vec2(x,k*x*x)) * sign(pos.x-x);
        }
        float round_rect(vec2 p, vec2 b, vec4 r) {
            r.xy = (p.x>0.0)?r.xy : r.zw; r.x  = (p.y>0.0)?r.x  : r.y;
            vec2 q = abs(p)-b+r.x; return min(max(q.x,q.y),0.0) + length(max(q,0.0)) - r.x;
        }
        float star(vec2 p, float r, float points, float ratio) {
            float an = 3.141593/points; float en = 3.141593/(ratio*(points-2.) + 2.); 
            vec2  acs = vec2(cos(an),sin(an)); vec2  ecs = vec2(cos(en),sin(en));
            float bn = mod(atan(p.x,p.y),2.0*an) - an;
            p = length(p)*vec2(cos(bn),abs(sin(bn))); p -= r*acs; p += ecs*clamp( -dot(p,ecs), 0.0, r*acs.y/ecs.y);
            return length(p)*sign(p.x);
        }
        float H(float i, float j, vec2 P) { return fract(sin(dot(ceil(P+vec2(i,j)), iResolution.xy )) * 4000.0); }
        float n_noise( vec2 P) {
            float s=0.0, w = .5;
            for (int i=0; i < 3 ; i++) {
                P *= mat2(.866,-.5,.5,.866); vec2 F = fract( P );  F *= F*(3.0-2.0*F);
                s += w* mix( mix(H(0.,0.,P) , H(1.,0.,P), F.x), mix(H(0.,1.,P) , H(1.,1.,P), F.x), F.y );
                w *= .4; P *= 1.9;
            } return s;
        }
        vec3 portal(vec2 pixel, float time) {
            float l = length( pixel ), a = atan(pixel.y, pixel.x) / 6.28 + .5, k = 10.;
            a = fract(a + l*.3 - time*.01 ); vec2 U = vec2( l+time*.3, a );
            int idx = int( 4.* pow( mix( n_noise(U*k), n_noise(U*k-vec2(0.,k)), U.y) * 1.5, 2.5));
            if (idx <= 0) return vec3(.18, .53, .09); if (idx == 1) return vec3(.56, .89, .16);
            if (idx == 2) return vec3(.35, .84, .11); return vec3(.92, .98, .85);
        }

        vec3 color_for_pixel(vec2 pixel, float time) { 
            pixel = rotateAt(pixel, sin(time*2.)*.1, vec2(0., -.6)); pixel.y += .1;

            if (mod(time, 2.0) > 1.91) {
                float d = round_rect(pixel+vec2(.07,-.16), vec2(.24,0.0), vec4(0.0));
                if (d < .008) return vec3(0.0);      
            } else { 
                vec2 pupil_warp = pixel + vec2(.095,-.18);
                pupil_warp.x -= noise(vec2(floor(time+0.5)*7.0+.5, 0.5))*.1;
                pupil_warp.y -= noise(vec2(floor(time+0.5)*9.0+.5, 0.5))*.1;
                pupil_warp.x = abs(pupil_warp.x) - .16;
                float d = star(pupil_warp, 0.019, 6., .9);
                if (d < 0.007) return vec3(.1);

                vec2 eye = vec2(abs(pixel.x+.1)-.17, pixel.y*.93 - .16);
                d = length(eye) - .16; if (d < 0.) return vec3(step(.013, -d));

                bool should_show = pixel.y < 0.25 && (abs(pixel.x+.29) < .05 || abs(pixel.x-.12) < .085);
                if (abs(d - .04) < .0055 && should_show) return vec3(0.0);
            }

            float d = bezier(pixel, vec2(-.26, -.28), vec2(-.05,-.42), vec2(.115, -.25));
            if (d < .11) {
                float width = .065; vec2 teeth = pixel; teeth.x = mod(teeth.x, width)-width*.5;
                teeth.y -= pow(pixel.x+.09, 2.) * 1.5 - .34; teeth.y = abs(teeth.y)-.06;
                d = parabola(teeth, 38.);
                if (d < 0. && abs(pixel.x+.06) < .194) return vec3(0.902, 0.890, 0.729)*step(d, -.01);

                vec2 tongue = rotateAt(pixel, sin(time*2.-1.5)*.15+.1, vec2(0.,-.5));
                float tongue_thickness = rmap(tongue.x, -.16, .01, .02, .045);
                d = bezier(tongue, vec2(-.16, -.35), vec2(.001,-.33), vec2(.01, -.5)) - tongue_thickness;
                if (d < 0.0) return vec3(0.816, 0.302, 0.275)*step(d, -0.01);
                return vec3(.42, .147, .152); 
            } 

            if (d < .12 || (abs(d-.16) < .005 && (pixel.x*-6.4 > -pixel.y+1.6 || pixel.x*1.7 > -pixel.y+.1 || pixel.y < -0.49))) 
                return vec3(0.0); 

            if (d < .16) return vec3(.838, .799, 0.76);

            d = min(bezier(pixel, vec2(-.15, -.13), vec2(-.21,-.14), vec2(-.14, .08)),
                    bezier(pixel, vec2(-.085, -.01), vec2(-.12, -.13), vec2(-.15,-.13)));
            if (d < 0.0055) return vec3(0.0);

            d = bezier(pixel, vec2(-.34, .38), vec2(-.05, 0.5 + cos(time)*.1), vec2(.205, .36)) - 0.035;
            if (d < 0.0) return vec3(.71, .839, .922)*step(d, -.013);

            d = min(round_rect(pixel, vec2(.36, .6385), vec4(.34, .415, .363, .315)),
                    round_rect(pixel + vec2(-.32, .15), vec2(.15, 0.12), vec4(.13,.1,.13,.13)));
            if (d < 0.) return vec3(.838, .799, .76)*step(d, -.01);

            float twist = sin(time*2.-length(pixel)*2.1)*.12;
            vec2 hair = rotateAt(pixel, twist, vec2(0.,.1)); hair -= vec2(.08,.15); hair.x *= 1.3;
            hair = warp(hair, 4.0, 0.07); d = star(hair, 0.95, 11., .28);
            if (d < 0.) return vec3(0.682, 0.839, 0.929)*step(d, -0.012);
            return portal(pixel, time);
        }

        void main() {
            vec2 st = (2.0*gl_FragCoord.xy - iResolution.xy)/iResolution.y;
            
            // Dynamic Zoom Effect for super-fast visual morphing transition safely built into the UVs directly 
            st *= uZoom;
            
            // Subtle physical mouse interactivity
            st += vec2(-iMouse.x * 0.2, -iMouse.y * 0.2); 
            
            st += vec2(sin(iTime)*0.05, cos(iTime)*0.05); 
            vec3 sum = color_for_pixel(st, iTime);
            
            // HYPER SPEED GLOW SYNTHESIS: Makes the black outlines glow Neon Cyan!
            float luma = dot(sum, vec3(0.299, 0.587, 0.114));
            vec3 hyperGlow = vec3(0.0, 1.0, 0.8) * iSpeedLevel * (1.0 - luma) * 3.0;

            gl_FragColor = vec4(sum + hyperGlow, uOpacity); 
        }
    `
});

// --- SCENE 2: HAPPY JUMPING BLOB (FADES IN AFTER RICK) ---
const blobMaterial = new THREE.ShaderMaterial({
    uniforms: {
        iTime: { value: 0.0 }, iResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        iMouse: { value: new THREE.Vector2(0, 0) }, iSpeedLevel: { value: 0.0 }, 
        uOpacity: { value: 0.0 }, uZoom: { value: 1.0 }
    },
    transparent: true, blending: THREE.NormalBlending, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position, 1.0); }`,
    fragmentShader: `
        precision highp float;
        uniform float iTime; uniform vec2 iResolution; uniform vec2 iMouse;
        uniform float iSpeedLevel; uniform float uOpacity; uniform float uZoom;

        float smin( float a, float b, float k ) {
            float h = max(k-abs(a-b),0.0); return min(a, b) - h*h*0.25/k;
        }
        vec2 smin( vec2 a, vec2 b, float k ) {
            float h = clamp( 0.5+0.5*(b.x-a.x)/k, 0.0, 1.0 ); return mix( b, a, h ) - k*h*(1.0-h);
        }
        float smax( float a, float b, float k ) {
            float h = max(k-abs(a-b),0.0); return max(a, b) + h*h*0.25/k;
        }
        float sdSphere( vec3 p, float s ) { return length(p)-s; }
        float sdEllipsoid( in vec3 p, in vec3 r ) {
            float k0 = length(p/r); float k1 = length(p/(r*r)); return k0*(k0-1.0)/k1;
        }
        vec2 sdStick(vec3 p, vec3 a, vec3 b, float r1, float r2) {
            vec3 pa = p-a, ba = b-a; float h = clamp( dot(pa,ba)/dot(ba,ba), 0.0, 1.0 );
            return vec2( length( pa - ba*h ) - mix(r1,r2,h*h*(3.0-2.0*h)), h );
        }
        vec4 opU( vec4 d1, vec4 d2 ) { return (d1.x<d2.x) ? d1 : d2; }

        float href; float hsha;

        vec4 map( in vec3 pos, float atime ) {
            hsha = 1.0;
            float t1 = fract(atime); float t4 = abs(fract(atime*0.5)-0.5)/0.5;
            float p = 4.0*t1*(1.0-t1); float pp = 4.0*(1.0-2.0*t1);
            vec3 cen = vec3( 0.5*(-1.0 + 2.0*t4), pow(p,2.0-p) + 0.1, floor(atime) + pow(t1,0.7) -1.0 );

            vec2 uu = normalize(vec2( 1.0, -pp )); vec2 vv = vec2(-uu.y, uu.x);
            float sy = 0.5 + 0.5*p; float compress = 1.0-smoothstep(0.0,0.4,p);
            sy = sy*(1.0-compress) + compress; float sz = 1.0/sy;

            vec3 q = pos - cen;
            float rot = -0.25*(-1.0 + 2.0*t4); float rc = cos(rot); float rs = sin(rot);
            q.xy = mat2(rc,rs,-rs,rc)*q.xy; vec3 r = q; href = q.y;
            q.yz = vec2( dot(uu,q.yz), dot(vv,q.yz) );
            
            float deli = sdEllipsoid( q, vec3(0.25, 0.25*sy, 0.25*sz) );
            vec4 res = vec4( deli, 2.0, 0.0, 1.0 );

            float fh = -0.1 - 0.05*(sin(pos.x*2.0)+sin(pos.z*2.0));
            float t5f = fract(atime+0.05); float t5i = floor(atime+0.05); 
            float bt4 = abs(fract(t5i*0.5)-0.5)/0.5;
            vec2  bcen = vec2( 0.5*(-1.0+2.0*bt4),t5i+pow(t5f,0.7)-1.0 );
            
            float k = length(pos.xz-bcen);
            float tt = t5f*15.0-6.2831 - k*3.0;
            fh -= 0.1*exp(-k*k)*sin(tt)*exp(-max(tt,0.0)/2.0)*smoothstep(0.0,0.01,t5f);
            float d = pos.y - fh;
            
            // Bubbles
            vec3 vp = vec3( mod(abs(pos.x),3.0)-1.5,pos.y,mod(pos.z+1.5,3.0)-1.5);
            vec2 id = vec2( floor(pos.x/3.0), floor((pos.z+1.5)/3.0) );
            float fid = id.x*11.1 + id.y*31.7; float fy = fract(fid*1.312+atime*0.1);
            float y = -1.0+4.0*fy; vec3 rad = vec3(0.7,1.0+0.5*sin(fid),0.7);
            rad -= 0.1*(sin(pos.x*3.0)+sin(pos.y*4.0)+sin(pos.z*5.0));    
            float siz = 4.0*fy*(1.0-fy);
            float d2 = sdEllipsoid( vp-vec3(0.5,y,0.0), siz*rad );
            d2 -= 0.03*smoothstep(-1.0,1.0,sin(18.0*pos.x)+sin(18.0*pos.y)+sin(18.0*pos.z));
            d2 *= 0.6; d2 = min(d2,2.0); d = smin( d, d2, 0.32 );
            if( d<res.x ) { res = vec4(d,1.0,0.0,1.0); hsha=sqrt(siz); }

            if( deli-1.0 < res.x ) {
                float t2 = fract(atime+0.8); float p2 = 0.5-0.5*cos(6.2831*t2);
                r.z += 0.05-0.2*p2; r.y += 0.2*sy-0.2; vec3 sq = vec3( abs(r.x), r.yz );
                vec3 h = r; float hr = sin(0.791*atime); hr = 0.7*sign(hr)*smoothstep(0.5,0.7,abs(hr));
                h.xz = mat2(cos(hr),sin(hr),-sin(hr),cos(hr))*h.xz;
                vec3 hq = vec3( abs(h.x), h.yz );
                float d1  = sdEllipsoid( h-vec3(0.0,0.20,0.02), vec3(0.08,0.2,0.15) );
                float d2_1 = sdSphere( h-vec3(0.0,0.21,-0.1), 0.2 );
                float d_f = smin( d1, d2_1, 0.1 );
                res.x = smin( res.x, d_f, 0.1 );
                
                float yy = r.y-0.02-2.5*r.x*r.x;
                res.x += 0.001*sin(yy*120.0)*(1.0-smoothstep(0.0,0.1,abs(yy)));
                
                vec2 arms = sdStick( sq, vec3(0.18-0.06*hr*sign(r.x),0.2,-0.05), vec3(0.3+0.1*p2,-0.2+0.3*p2,-0.15), 0.03, 0.06 );
                res.xz = smin( res.xz, arms, 0.01+0.04*(1.0-arms.y)*(1.0-arms.y)*(1.0-arms.y) );
                    
                float t3 = fract(atime+0.9); float p3 = 4.0*t3*(1.0-t3);
                vec2 ear = sdStick( hq, vec3(0.15,0.32,-0.05), vec3(0.2+0.05*p3,0.2+0.2*p3,-0.07), 0.01, 0.04 );
                res.xz = smin( res.xz, ear, 0.01 );
                
                float d_mouth = sdEllipsoid( h-vec3(0.0,0.15+4.0*hq.x*hq.x,0.15), vec3(0.1,0.04,0.2) );
                res.w = 0.3+0.7*clamp( d_mouth*150.0,0.0,1.0); res.x = smax( res.x, -d_mouth, 0.03 );

                float t6 = cos(6.2831*(atime*0.5+0.25)); float ccc = cos(1.57*t6*sign(r.x)); float sss = sin(1.57*t6*sign(r.x));
                vec3 base = vec3(0.12,-0.07,-0.1); base.y -= 0.1/sy;
                vec2 legs = sdStick( sq, base, base + vec3(0.2,-ccc,sss)*0.2, 0.04, 0.07 );
                res.xz = smin( res.xz, legs, 0.07 );
                    
                float blink = pow(0.5+0.5*sin(2.1*iTime),20.0);
                float eyeball = sdSphere(hq-vec3(0.08,0.27,0.06),0.065+0.02*blink); res.x = smin( res.x, eyeball, 0.03 );
                
                vec3 cq = hq-vec3(0.1,0.34,0.08); cq.xy = mat2(0.8,0.6,-0.6,0.8)*cq.xy;
                float d_cq = sdEllipsoid( cq, vec3(0.06,0.03,0.03) ); res.x = smin( res.x, d_cq, 0.03 );

                float eo = 1.0-0.5*smoothstep(0.01,0.04,length((hq.xy-vec2(0.095,0.285))*vec2(1.0,1.1)));
                res = opU( res, vec4(sdSphere(hq-vec3(0.08,0.28,0.08),0.060),3.0,0.0,eo));
                res = opU( res, vec4(sdSphere(hq-vec3(0.075,0.28,0.102),0.0395),4.0,0.0,1.0));
            }

            if( pos.y-1.0 < res.x ) {
                float fs = 5.0; vec3 qos = fs*vec3(pos.x, pos.y-fh, pos.z );
                vec2 id = vec2( floor(qos.x+0.5), floor(qos.z+0.5) );
                vec3 vp = vec3( fract(qos.x+0.5)-0.5,qos.y,fract(qos.z+0.5)-0.5);
                vp.xz += 0.1*cos( id.x*130.143 + id.y*120.372 + vec2(0.0,2.0) );
                float den = sin(id.x*0.1+sin(id.y*0.091))+sin(id.y*0.1);
                float fid = id.x*0.143 + id.y*0.372; float ra = smoothstep(0.0,0.1,den*0.1+fract(fid)-0.95);
                float d_sph = sdSphere( vp, 0.35*ra )/fs; if( d_sph<res.x ) res = vec4(d_sph,5.0,qos.y,1.0);
            }
            return res;
        }

        vec4 raycast( in vec3 ro, in vec3 rd, float time ) {
            vec4 res = vec4(-1.0,-1.0,0.0,1.0);
            float tmax = 10.0;
            float tp = (3.4-ro.y)/rd.y; if( tp>0.0 ) tmax = min( tmax, tp );
            float t = 0.5;
            for( int i=0; i<128; i++ ) {
                if (t >= tmax) break;
                vec4 h = map( ro+rd*t, time );
                if( abs(h.x)<(0.001*t) ) { res = vec4(t,h.yzw); break; }
                t += h.x;
            }
            return res;
        }

        float calcSoftshadow( in vec3 ro, in vec3 rd, float time ) {
            float res = 1.0; float tmax = 5.0; float t = 0.02;
            for( int i=0; i<30; i++ ) {
                float h = map( ro + rd*t, time ).x;
                res = min( res, mix(1.0,16.0*h/t, hsha) ); t += clamp( h, 0.05, 0.40 );
                if( res<0.005 || t>tmax ) break;
            }
            return clamp( res, 0.0, 1.0 );
        }

        vec3 calcNormal( in vec3 pos, float time ) {
            vec2 e = vec2(1.0,-1.0)*0.5773*0.001;
            return normalize( e.xyy*map( pos + e.xyy, time ).x + e.yyx*map( pos + e.yyx, time ).x + 
                              e.yxy*map( pos + e.yxy, time ).x + e.xxx*map( pos + e.xxx, time ).x );
        }

        float calcOcclusion( in vec3 pos, in vec3 nor, float time ) {
            float occ = 0.0; float sca = 1.0;
            for( int i=0; i<5; i++ ) {
                float h = 0.01 + 0.11*float(i)/4.0;
                vec3 opos = pos + h*nor; float d = map( opos, time ).x;
                occ += (h-d)*sca; sca *= 0.95;
            }
            return clamp( 1.0 - 2.0*occ, 0.0, 1.0 );
        }

        mat3 setCamera( in vec3 ro, in vec3 ta, float cr ) {
            vec3 cw = normalize(ta-ro); vec3 cp = vec3(sin(cr), cos(cr),0.0);
            vec3 cu = normalize( cross(cw,cp) ); vec3 cv = cross(cu,cw); return mat3( cu, cv, cw );
        }

        void main() {
            vec2 p = (-iResolution.xy + 2.0*gl_FragCoord.xy)/iResolution.y;
            p *= uZoom;
            
            float time = iTime - 2.6; time *= 0.9;
            float cl = sin(0.5*time); 
            
            // SUBTLE MOUSE INTERACTIVITY (Gentle rotation and tilt scale based on mouse coordinates)
            float an = 1.57 + 0.7*sin(0.15*time) + iMouse.x * 0.5;
            vec3 ta = vec3( 0.0, 0.65, -0.6+time*1.0 - 0.4*cl) + vec3(0.0, iMouse.y * 0.5, 0.0);
            
            vec3 ro = ta + vec3( 1.3*cos(an), -0.250, 1.3*sin(an) );
            float ti = fract(time-0.15); ti = 4.0*ti*(1.0-ti);        
            ta.y += 0.15*ti*ti*(3.0-2.0*ti)*smoothstep(0.4,0.9,cl);
            
            float t4 = abs(fract(time*0.5)-0.5)/0.5; float bou = -1.0 + 2.0*t4;
            ro += 0.06*sin(time*12.0+vec3(0.0,2.0,4.0))*smoothstep( 0.85, 1.0, abs(bou) );
            mat3 ca = setCamera( ro, ta, 0.0 ); vec3 rd = ca * normalize( vec3(p,1.8) );
            
            // Hyper speed background synthesis
            vec3 hyperBg = vec3(0.2, 1.0, 0.4) * iSpeedLevel * 1.5;
            vec3 col = vec3(0.5, 0.8, 0.9) - max(rd.y,0.0)*0.5 + hyperBg;
            
            vec2 uv = 1.5*rd.xz/rd.y;
            float skycl  = 1.0*(sin(uv.x)+sin(uv.y)); uv *= mat2(0.8,0.6,-0.6,0.8)*2.1;
            skycl += 0.5*(sin(uv.x)+sin(uv.y));
            col += 0.1*(-1.0+2.0*smoothstep(-0.1,0.1,skycl-0.4));
            
            // Massive Hyper Fog on the horizon
            col = mix( col, vec3(0.5, 0.7, .9) + hyperBg, exp(-10.0*max(rd.y,0.0)) );    

            vec4 res = raycast(ro,rd, time);
            if( res.y>-0.5 ) {
                float t = res.x; vec3 pos = ro + t*rd;
                vec3 nor = calcNormal( pos, time ); vec3 ref = reflect( rd, nor ); float focc = res.w;
                vec3 mcol = vec3(0.2); float ks = 1.0;

                if( res.y>4.5 ) { 
                     mcol = vec3(0.14,0.048,0.0); vec2 id = floor(5.0*pos.xz+0.5);
                     mcol += 0.036*cos((id.x*11.1+id.y*37.341) + vec3(0.0,1.0,2.0) );
                     mcol = max(mcol,0.0); focc = clamp(4.0*res.z,0.0,1.0);
                } else if( res.y>3.5 ) { mcol = vec3(0.0); } 
                else if( res.y>2.5 ) { mcol = vec3(0.4); } 
                else if( res.y>1.5 ) { 
                    mcol = mix(vec3(0.144,0.09,0.0036),vec3(0.36,0.1,0.04),res.z*res.z);
                    mcol = mix(mcol,vec3(0.14,0.09,0.06)*2.0, (1.0-res.z)*smoothstep(-0.15, 0.15, -href));
                } else {
                    mcol = vec3(0.05,0.09,0.02);
                    float f = 0.2*(-1.0+2.0*smoothstep(-0.2,0.2,sin(18.0*pos.x)+sin(18.0*pos.y)+sin(18.0*pos.z)));
                    mcol += f*vec3(0.06,0.06,0.02); ks = 0.5 + pos.y*0.15;
                    vec2 mp = vec2(pos.x-0.5*(mod(floor(pos.z+0.5),2.0)*2.0-1.0), fract(pos.z+0.5)-0.5 );
                    float mark = 1.0-smoothstep(0.1, 0.5, length(mp));
                    mark *= smoothstep(0.0, 0.1, floor(time) - floor(pos.z+0.5) );
                    mcol *= mix( vec3(1.0), vec3(0.5,0.5,0.4), mark ); ks *= 1.0-0.5*mark;
                }
                
                float occ = calcOcclusion( pos, nor, time )*focc; float fre = clamp(1.0+dot(nor,rd),0.0,1.0);
                vec3 sun_lig = normalize( vec3(0.6, 0.35, 0.5) ); float sun_dif = clamp(dot( nor, sun_lig ), 0.0, 1.0 ); 
                vec3 sun_hal = normalize( sun_lig-rd ); float sun_sha = calcSoftshadow( pos, sun_lig, time );
                float sun_spe = ks*pow(clamp(dot(nor,sun_hal),0.0,1.0),8.0)*sun_dif*(0.04+0.96*pow(clamp(1.0+dot(sun_hal,rd),0.0,1.0),5.0));
                float sky_dif = sqrt(clamp( 0.5+0.5*nor.y, 0.0, 1.0 ));
                float sky_spe = ks*smoothstep( 0.0, 0.5, ref.y )*(0.04+0.96*pow(fre,4.0));
                float bou_dif = sqrt(clamp( 0.1-0.9*nor.y, 0.0, 1.0 ))*clamp(1.0-0.1*pos.y,0.0,1.0);
                float bac_dif = clamp(0.1+0.9*dot( nor, normalize(vec3(-sun_lig.x,0.0,-sun_lig.z))), 0.0, 1.0 );
                float sss_dif = fre*sky_dif*(0.25+0.75*sun_dif*sun_sha);

                vec3 lin = vec3(0.0);
                lin += sun_dif*vec3(8.10,6.00,4.20)*vec3(sun_sha,sun_sha*sun_sha*0.5+0.5*sun_sha,sun_sha*sun_sha);
                lin += sky_dif*vec3(0.50,0.70,1.00)*occ;
                lin += bou_dif*vec3(0.20,0.70,0.10)*occ;
                lin += bac_dif*vec3(0.45,0.35,0.25)*occ;
                lin += sss_dif*vec3(3.25,2.75,2.50)*occ;
                mcol = mcol*lin;
                mcol += sun_spe*vec3(9.90,8.10,6.30)*sun_sha;
                mcol += sky_spe*vec3(0.20,0.30,0.65)*occ*occ;
                
                // HYPER SPEED GLOW SYNTHESIS: Volumetric Edge Plasma!
                vec3 hyperRim = vec3(0.2, 1.0, 0.4) * iSpeedLevel * pow(fre, 3.0) * 6.0;
                mcol += hyperRim;
                
                col = pow(mcol,vec3(0.8,0.9,1.0) );
                
                // Thicken depth fog when flying at hyperspeed
                col = mix( col, vec3(0.5,0.7,0.9) + hyperBg, 1.0-exp( -(0.0001 + 0.005*iSpeedLevel)*t*t*t ) );
            }

            col = col*vec3(1.11,0.89,0.79);
            col = 1.35*col/(1.0+col); col = pow( col, vec3(0.4545) );

            vec3 tot = clamp(col,0.0,1.0); tot = tot*tot*(3.0-2.0*tot);
            vec2 q = gl_FragCoord.xy/iResolution.xy;
            tot *= 0.5 + 0.5*pow(16.0*q.x*q.y*(1.0-q.x)*(1.0-q.y),0.25);
            
            gl_FragColor = vec4(tot, uOpacity);
        }
    `
});

// --- SCENE 3: OCTAGRAMS TUNNEL ---
const raymarchMaterial = new THREE.ShaderMaterial({
    uniforms: {
        iTime: { value: 0.0 }, iResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        iMouse: { value: new THREE.Vector2(0, 0) }, iSpeedLevel: { value: 0.0 }, 
        uOpacity: { value: 0.0 }, uZoom: { value: 1.0 }
    },
    transparent: true, blending: THREE.NormalBlending, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position, 1.0); }`,
    fragmentShader: `
        precision highp float;
        uniform float iTime; uniform vec2 iResolution; uniform vec2 iMouse;
        uniform float iSpeedLevel; uniform float uOpacity; uniform float uZoom;
        
        float gTime = 0.;
        mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c,s,-s,c); }
        float sdBox( vec3 p, vec3 b ) { vec3 q = abs(p) - b; return length(max(q,0.0)) + min(max(q.x,max(q.y,q.z)),0.0); }
        float box(vec3 pos, float scale) {
            pos *= scale; float base = sdBox(pos, vec3(.4,.4,.1)) /1.5;
            pos.xy *= 5.; pos.y -= 3.5; pos.xy *= rot(.75); return -base;
        }
        float box_set(vec3 pos, float t) {
            vec3 pos_origin = pos; pos = pos_origin;
            pos .y += sin(gTime * 0.4) * 2.5; pos.xy *= rot(.8); float box1 = box(pos, 2. - abs(sin(gTime * 0.4)) * 1.5);
            pos = pos_origin; pos .y -=sin(gTime * 0.4) * 2.5; pos.xy *= rot(.8); float box2 = box(pos, 2. - abs(sin(gTime * 0.4)) * 1.5);
            pos = pos_origin; pos .x +=sin(gTime * 0.4) * 2.5; pos.xy *= rot(.8); float box3 = box(pos, 2. - abs(sin(gTime * 0.4)) * 1.5);	
            pos = pos_origin; pos .x -=sin(gTime * 0.4) * 2.5; pos.xy *= rot(.8); float box4 = box(pos, 2. - abs(sin(gTime * 0.4)) * 1.5);	
            pos = pos_origin; pos.xy *= rot(.8); float box5 = box(pos,.5) * 6.;	
            pos = pos_origin; float box6 = box(pos,.5) * 6.;	
            return max(max(max(max(max(box1,box2),box3),box4),box5),box6);
        }
        float map(vec3 pos, float t) { return box_set(pos, t); }

        void main() {
            vec2 p = (gl_FragCoord.xy * 2. - iResolution.xy) / min(iResolution.x, iResolution.y);
            
            // Dynamic Zoom Morph
            p *= uZoom;
            
            // Subtle mouse shifts
            vec3 ro = vec3(iMouse.x * 0.8, -0.2 + iMouse.y * 0.8, iTime * 4.0);
            vec3 ray = normalize(vec3(p, 1.5));
            ray.xy = ray.xy * rot(sin(iTime * .03) * 5. - iMouse.x * 0.4);
            ray.yz = ray.yz * rot(sin(iTime * .05) * .2 + iMouse.y * 0.2);
            
            float t = 0.1; vec3 col = vec3(0.); float ac = 0.0;
            for (int i = 0; i < 99; i++){
                vec3 pos = ro + ray * t; pos = mod(pos-2., 4.) -2.;
                gTime = iTime - float(i) * 0.01;
                float d = map(pos, iTime); d = max(abs(d), 0.01);
                ac += exp(-d*23.); t += d * 0.55;
            }
            col = vec3(ac * 0.02);
            col += vec3(0.0, 0.2 * abs(sin(iTime)), 0.5 + sin(iTime) * 0.2);
            vec3 hyperColor = vec3(1.2 * iSpeedLevel, 0.1 * iSpeedLevel, 0.4 * iSpeedLevel);
            col += hyperColor * (ac * 0.025);
            
            float alpha = (1.0 - t * (0.02 + 0.02 * sin (iTime))) * uOpacity;
            gl_FragColor = vec4(col, alpha);
        }
    `
});

// --- SCENE 4: SEASCAPE ---
const seascapeMaterial = new THREE.ShaderMaterial({
    uniforms: {
        iTime: { value: 0.0 }, iResolution: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        iMouse: { value: new THREE.Vector2(0, 0) }, iSpeedLevel: { value: 0.0 }, 
        uOpacity: { value: 0.0 }, uZoom: { value: 1.0 }
    },
    transparent: true, blending: THREE.NormalBlending, depthWrite: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position, 1.0); }`,
    fragmentShader: `
        precision highp float;
        uniform float iTime; uniform vec2 iResolution; uniform vec2 iMouse;
        uniform float iSpeedLevel; uniform float uOpacity; uniform float uZoom;

        const int NUM_STEPS = 32;
        const float PI      = 3.141592;
        const float EPSILON = 1e-3;
        #define EPSILON_NRM (0.1 / iResolution.x)

        const int ITER_GEOMETRY = 3;
        const int ITER_FRAGMENT = 5;
        const float SEA_HEIGHT = 0.6;
        const float SEA_CHOPPY = 4.0;
        const float SEA_SPEED = 0.8;
        const float SEA_FREQ = 0.16;
        const vec3 SEA_BASE = vec3(0.0,0.09,0.18);
        const vec3 SEA_WATER_COLOR = vec3(0.8,0.9,0.6)*0.6;
        #define SEA_TIME (1.0 + iTime * SEA_SPEED)
        const mat2 octave_m = mat2(1.6,1.2,-1.2,1.6);

        mat3 fromEuler(vec3 ang) {
            vec2 a1 = vec2(sin(ang.x),cos(ang.x));
            vec2 a2 = vec2(sin(ang.y),cos(ang.y));
            vec2 a3 = vec2(sin(ang.z),cos(ang.z));
            mat3 m;
            m[0] = vec3(a1.y*a3.y+a1.x*a2.x*a3.x,a1.y*a2.x*a3.x+a3.y*a1.x,-a2.y*a3.x);
            m[1] = vec3(-a2.y*a1.x,a1.y*a2.y,a2.x);
            m[2] = vec3(a3.y*a1.x*a2.x+a1.y*a3.x,a1.x*a3.x-a1.y*a3.y*a2.x,a2.y*a3.y);
            return m;
        }
        float hash( vec2 p ) {
            float h = dot(p,vec2(127.1,311.7)); 
            return fract(sin(h)*43758.5453123);
        }
        float noise( in vec2 p ) {
            vec2 i = floor( p );
            vec2 f = fract( p );    
            vec2 u = f*f*(3.0-2.0*f);
            return -1.0+2.0*mix( mix( hash( i + vec2(0.0,0.0) ), 
                             hash( i + vec2(1.0,0.0) ), u.x),
                        mix( hash( i + vec2(0.0,1.0) ), 
                             hash( i + vec2(1.0,1.0) ), u.x), u.y);
        }

        float diffuse(vec3 n,vec3 l,float p) { return pow(dot(n,l) * 0.4 + 0.6,p); }
        float specular(vec3 n,vec3 l,vec3 e,float s) {    
            float nrm = (s + 8.0) / (PI * 8.0);
            return pow(max(dot(reflect(e,n),l),0.0),s) * nrm;
        }

        vec3 getSkyColor(vec3 e) {
            e.y = (max(e.y,0.0)*0.8+0.2)*0.8;
            return vec3(pow(1.0-e.y,2.0), 1.0-e.y, 0.6+(1.0-e.y)*0.4) * 1.1;
        }

        float sea_octave(vec2 uv, float choppy) {
            uv += noise(uv);        
            vec2 wv = 1.0-abs(sin(uv));
            vec2 swv = abs(cos(uv));    
            wv = mix(wv,swv,wv);
            return pow(1.0-pow(wv.x * wv.y,0.65),choppy);
        }

        float map(vec3 p) {
            float freq = SEA_FREQ;
            float amp = SEA_HEIGHT;
            float choppy = SEA_CHOPPY;
            vec2 uv = p.xz; uv.x *= 0.75;
            
            float d, h = 0.0;    
            for(int i = 0; i < ITER_GEOMETRY; i++) {        
                d = sea_octave((uv+SEA_TIME)*freq,choppy);
                d += sea_octave((uv-SEA_TIME)*freq,choppy);
                h += d * amp;        
                uv *= octave_m; freq *= 1.9; amp *= 0.22;
                choppy = mix(choppy,1.0,0.2);
            }
            return p.y - h;
        }

        float map_detailed(vec3 p) {
            float freq = SEA_FREQ;
            float amp = SEA_HEIGHT;
            float choppy = SEA_CHOPPY;
            vec2 uv = p.xz; uv.x *= 0.75;
            
            float d, h = 0.0;    
            for(int i = 0; i < ITER_FRAGMENT; i++) {        
                d = sea_octave((uv+SEA_TIME)*freq,choppy);
                d += sea_octave((uv-SEA_TIME)*freq,choppy);
                h += d * amp;        
                uv *= octave_m; freq *= 1.9; amp *= 0.22;
                choppy = mix(choppy,1.0,0.2);
            }
            return p.y - h;
        }

        vec3 getSeaColor(vec3 p, vec3 n, vec3 l, vec3 eye, vec3 dist) {  
            float fresnel = clamp(1.0 - dot(n, -eye), 0.0, 1.0);
            fresnel = min(fresnel * fresnel * fresnel, 0.5);
            
            vec3 reflected = getSkyColor(reflect(eye, n));    
            vec3 refracted = SEA_BASE + diffuse(n, l, 80.0) * SEA_WATER_COLOR * 0.12; 
            
            vec3 color = mix(refracted, reflected, fresnel);
            
            float atten = max(1.0 - dot(dist, dist) * 0.001, 0.0);
            color += SEA_WATER_COLOR * (p.y - SEA_HEIGHT) * 0.18 * atten;
            color += specular(n, l, eye, 600.0 * inversesqrt(dot(dist,dist)));
            
            // HYPER SPEED GLOW SYNTHESIS: Neon Cyan Crest Emission!
            vec3 hyperCyan = vec3(0.0, 1.0, 0.8) * iSpeedLevel * fresnel * 2.5;
            color += hyperCyan;
            
            return color;
        }

        vec3 getNormal(vec3 p, float eps) {
            vec3 n;
            n.y = map_detailed(p);    
            n.x = map_detailed(vec3(p.x+eps,p.y,p.z)) - n.y;
            n.z = map_detailed(vec3(p.x,p.y,p.z+eps)) - n.y;
            n.y = eps;
            return normalize(n);
        }

        float heightMapTracing(vec3 ori, vec3 dir, out vec3 p) {  
            float tm = 0.0;
            float tx = 1000.0;    
            float hx = map(ori + dir * tx);
            if(hx > 0.0) {
                p = ori + dir * tx;
                return tx;   
            }
            float hm = map(ori);    
            for(int i = 0; i < NUM_STEPS; i++) {
                float tmid = mix(tm, tx, hm / (hm - hx));
                p = ori + dir * tmid;
                float hmid = map(p);        
                if(hmid < 0.0) {
                    tx = tmid;
                    hx = hmid;
                } else {
                    tm = tmid;
                    hm = hmid;
                }        
                if(abs(hmid) < EPSILON) break;
            }
            return mix(tm, tx, hm / (hm - hx));
        }

        vec3 getPixel(in vec2 coord, float time) {    
            vec2 uv = coord / iResolution.xy;
            
            // ZOOM MORPH UV WARP (Fast seamless warping algorithm built into Scene coord matrix)
            uv = (uv - 0.5) * uZoom + 0.5;
            
            uv = uv * 2.0 - 1.0;
            uv.x *= iResolution.x / iResolution.y;    
                
            // PHYSICAL MOUSE INTERACTIVITY (Gentle camera pivot over the water!)
            vec3 ang = vec3(sin(time*3.0)*0.1 + iMouse.y * 0.4, sin(time)*0.2+0.3 - iMouse.x * 0.8, time);    
            vec3 ori = vec3(0.0,3.5,time*5.0);
            
            vec3 dir = normalize(vec3(uv.xy,-2.0)); dir.z += length(uv) * 0.14;
            dir = normalize(dir) * fromEuler(ang);
            
            vec3 p;
            heightMapTracing(ori,dir,p);
            vec3 dist = p - ori;
            vec3 n = getNormal(p, dot(dist,dist) * EPSILON_NRM);
            vec3 light = normalize(vec3(0.0,1.0,0.8)); 
                     
            return mix(
                getSkyColor(dir),
                getSeaColor(p,n,light,dir,dist),
                pow(smoothstep(0.0,-0.02,dir.y),0.2));
        }

        void main() {
            vec2 fragCoord = gl_FragCoord.xy;
            float time = iTime * 0.3;
            vec3 color = getPixel(fragCoord, time);
            
            // Fading Pipeline integration
            gl_FragColor = vec4(pow(color,vec3(0.65)), uOpacity);
        }
    `
});

// Render Order ensures graceful fading rules between canvases
const quadA = new THREE.Mesh(geometry, rickMaterial);
quadA.renderOrder = 3; 

const quadB = new THREE.Mesh(geometry, blobMaterial);
quadB.renderOrder = 2;
quadB.visible = false; 

const quadC = new THREE.Mesh(geometry, raymarchMaterial);
quadC.renderOrder = 1;
quadC.visible = false; 

const quadD = new THREE.Mesh(geometry, seascapeMaterial);
quadD.renderOrder = 0;
quadD.visible = false;

scene.add(quadA);
scene.add(quadB);
scene.add(quadC);
scene.add(quadD);


// ---- Auto Transition Logic (Fixed spacing to 12s per scene) ----
setInterval(() => {
    if (isPlaying && !isFading && currentSequence > 0) {
        isFading = true;
        transitionProgress = 0.0;
        currentSequence++;
        if (currentSequence > 3) currentSequence = 1; 
        
        if (currentSequence === 1) { quadB.visible = true; }
        if (currentSequence === 2) { quadC.visible = true; }
        if (currentSequence === 3) { quadD.visible = true; }
    }
}, 12000); 

// ---- Post-Processing Stack ----
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));

// Radial Motion Blur pass 
const motionBlurShader = {
    uniforms: { tDiffuse: { value: null }, u_speedNorm: { value: 0.0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position, 1.0); }`,
    fragmentShader: `
        uniform sampler2D tDiffuse; uniform float u_speedNorm; varying vec2 vUv;
        void main() {
            vec2 uv = vUv; vec4 color = vec4(0.0);
            vec2 dir = uv - vec2(0.5); float dist = length(dir); dir = normalize(dir);
            float blurAmount = u_speedNorm * 0.08 * dist; 
            int samples = 15;
            for(int i = 0; i < 15; i++) {
                float offset = float(i) / float(samples - 1);
                color += texture2D(tDiffuse, uv + dir * (offset * blurAmount));
            }
            color /= float(samples);
            float shift = u_speedNorm * 0.03;
            float r = texture2D(tDiffuse, uv + dir * (shift)).r;
            float b = texture2D(tDiffuse, uv - dir * (shift)).b;
            color.r = mix(color.r, r, u_speedNorm);
            color.b = mix(color.b, b, u_speedNorm);
            gl_FragColor = color;
        }
    `
};
const blurPass = new ShaderPass(motionBlurShader);
composer.addPass(blurPass);

// ---- Animation Loop ----
const clock = new THREE.Clock();

function animate() {
    requestAnimationFrame(animate);
    const delta = clock.getDelta();
    
    // Hyper Speed Physics applies equivalently across whatever scene is visible
    if (isClicking && isPlaying) {
        currentSpeed += 0.6 * delta; 
    } else {
        currentSpeed -= 5.0 * delta; 
    }
    
    const clampedSpeed = Math.max(1.0, Math.min(currentSpeed, 8.0));
    currentSpeed = clampedSpeed; 
    
    if (isPlaying) {
        globalTime += delta * clampedSpeed;
        audioElement.playbackRate = clampedSpeed;
    } else {
        globalTime += delta * 0.5; 
    }

    // MULTI-SHADER FAST ZOOM BURN ENGINE
    if (isFading) {
        // Fast transition (~0.6 seconds baseline instead of 4 seconds)
        transitionProgress += delta * 1.5 * clampedSpeed; 
        if (transitionProgress >= 1.0) {
            transitionProgress = 1.0;
            isFading = false;
            
            // Clean up invisible meshes completely so WebGL isn't wasting GPU
            if (currentSequence === 1) { quadC.visible = false; quadD.visible = false; }
            if (currentSequence === 2) { quadB.visible = false; quadD.visible = false; }
            if (currentSequence === 3) { quadB.visible = false; quadC.visible = false; }
            if (quadA.visible) { quadA.visible = false; scene.remove(quadA); } 
        }
        
        let outZoom = 1.0 - (0.8 * transitionProgress); // zooms deeply IN to screen
        let inZoom = 3.0 - (2.0 * transitionProgress); // zooming back towards viewer to 1.0 scale
        
        if (currentSequence === 1) { // Fading Blob IN
            blobMaterial.uniforms.uOpacity.value = transitionProgress;
            blobMaterial.uniforms.uZoom.value = inZoom;
            if (quadA.visible) { rickMaterial.uniforms.uOpacity.value = 1.0 - transitionProgress; rickMaterial.uniforms.uZoom.value = outZoom; }
            if (quadC.visible) { raymarchMaterial.uniforms.uOpacity.value = 1.0 - transitionProgress; raymarchMaterial.uniforms.uZoom.value = outZoom; }
            if (quadD.visible) { seascapeMaterial.uniforms.uOpacity.value = 1.0 - transitionProgress; seascapeMaterial.uniforms.uZoom.value = outZoom; }
        } else if (currentSequence === 2) { // Fading Octagrams IN
            raymarchMaterial.uniforms.uOpacity.value = transitionProgress;
            raymarchMaterial.uniforms.uZoom.value = inZoom;
            if (quadB.visible) { blobMaterial.uniforms.uOpacity.value = 1.0 - transitionProgress; blobMaterial.uniforms.uZoom.value = outZoom; }
            if (quadD.visible) { seascapeMaterial.uniforms.uOpacity.value = 1.0 - transitionProgress; seascapeMaterial.uniforms.uZoom.value = outZoom; }
        } else if (currentSequence === 3) { // Fading Seascape IN
            seascapeMaterial.uniforms.uOpacity.value = transitionProgress;
            seascapeMaterial.uniforms.uZoom.value = inZoom;
            if (quadB.visible) { blobMaterial.uniforms.uOpacity.value = 1.0 - transitionProgress; blobMaterial.uniforms.uZoom.value = outZoom; }
            if (quadC.visible) { raymarchMaterial.uniforms.uOpacity.value = 1.0 - transitionProgress; raymarchMaterial.uniforms.uZoom.value = outZoom; }
        }
    }

    speedReadout.textContent = clampedSpeed.toFixed(2) + 'x';
    if(clampedSpeed > 7.5) { statusText.textContent = "SYS: MAXIMUM_SPEED_REACHED"; } 
    else if (clampedSpeed > 4.0) { statusText.textContent = "SYS: ACCELERATING"; } 
    else if (isPlaying && !isClicking){ statusText.textContent = "SYS: HOLD_TO_ACCELERATE"; }

    let currentSpeedNorm = (clampedSpeed - 1.0) / 7.0;  
    
    // Inject massive radial motion blur spike natively via uniform whenever a transition passes its midpoint
    if (isFading) {
        let blurSpike = Math.sin(transitionProgress * Math.PI) * 2.0; 
        currentSpeedNorm = Math.max(currentSpeedNorm, blurSpike);
    }
    
    // Apply Uniforms safely
    if (quadA.visible) {
        rickMaterial.uniforms.iTime.value = globalTime;
        rickMaterial.uniforms.iMouse.value.x += (mouseX - rickMaterial.uniforms.iMouse.value.x) * 0.05;
        rickMaterial.uniforms.iMouse.value.y += (mouseY - rickMaterial.uniforms.iMouse.value.y) * 0.05;
        rickMaterial.uniforms.iSpeedLevel.value = currentSpeedNorm;
    }
    if (quadB.visible) {
        blobMaterial.uniforms.iTime.value = globalTime;
        blobMaterial.uniforms.iMouse.value.x += (mouseX - blobMaterial.uniforms.iMouse.value.x) * 0.05;
        blobMaterial.uniforms.iMouse.value.y += (mouseY - blobMaterial.uniforms.iMouse.value.y) * 0.05;
        blobMaterial.uniforms.iSpeedLevel.value = currentSpeedNorm;
    }
    if (quadC.visible) {
        raymarchMaterial.uniforms.iTime.value = globalTime;
        raymarchMaterial.uniforms.iMouse.value.x += (mouseX - raymarchMaterial.uniforms.iMouse.value.x) * 0.05;
        raymarchMaterial.uniforms.iMouse.value.y += (mouseY - raymarchMaterial.uniforms.iMouse.value.y) * 0.05;
        raymarchMaterial.uniforms.iSpeedLevel.value = currentSpeedNorm;
    }
    if (quadD.visible) {
        seascapeMaterial.uniforms.iTime.value = globalTime;
        seascapeMaterial.uniforms.iMouse.value.x += (mouseX - seascapeMaterial.uniforms.iMouse.value.x) * 0.05;
        seascapeMaterial.uniforms.iMouse.value.y += (mouseY - seascapeMaterial.uniforms.iMouse.value.y) * 0.05;
        seascapeMaterial.uniforms.iSpeedLevel.value = currentSpeedNorm;
    }
    
    blurPass.uniforms.u_speedNorm.value = currentSpeedNorm;
    
    composer.render();
}

animate();

window.addEventListener('resize', () => {
 function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;

  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));

  composer.setSize(width, height);

  const res = new THREE.Vector2(width, height);

  if (rickMaterial) rickMaterial.uniforms.iResolution.value = res;
  if (blobMaterial) blobMaterial.uniforms.iResolution.value = res;
  if (raymarchMaterial) raymarchMaterial.uniforms.iResolution.value = res;
  if (seascapeMaterial) seascapeMaterial.uniforms.iResolution.value = res;
}

// ONLY THIS 👇

// RUN ON START
resize();
});
