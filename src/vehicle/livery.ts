// Model space keeps the graphics registered to bonnets, hinges and wheel
// arches when the sprung shell moves. The same finish is used in the world
// and in the workshop, including its derivative-based minification.
export const vinyl=`
  if(uWrap>1.5 && vGlass<.5){
    vec3 ivory=vec3(.886,.869,.756);
    vec3 soot=vec3(.007,.010,.016);
    float side=abs(vPanel.x);
    float axis=vPanel.z;
    if (uWrap<2.5) {
      // Wide, slightly biased competition stripes and hairline flank tape.
      float d=abs(abs(vPanel.x+.192)-.136);
      float w=clamp(.7*fwidth(d),.001,.047);
      if(vPanel.y>.574 && side<.55) {
        diffuseColor.rgb=mix(diffuseColor.rgb,ivory,1.-smoothstep(.098-w,.098+w,d));
        diffuseColor.rgb=mix(diffuseColor.rgb,soot,1.-smoothstep(.004,.009+w,abs(d-.105)));
      }
      float h=abs(vPanel.y-.359-.019*axis);
      w=clamp(.66*fwidth(h),.001,.03);
      if(side>.762){
        diffuseColor.rgb=mix(diffuseColor.rgb,soot,1.-smoothstep(.074-w,.074+w,h));
        diffuseColor.rgb=mix(diffuseColor.rgb,ivory,1.-smoothstep(.007,.011+w,abs(h-.043)));
      }
    } else if(uWrap<3.5){
      // Three sweeping facets terminate on the rear deck.
      float d=axis+1.095*vPanel.y+.22*side-1.14;
      float aa=clamp(.74*fwidth(d),.002,.05);
      float f=d+.42;
      vec3 accent=mix(vec3(.004,.049,.119),vec3(.021,.294,.39),step(.21,f));
      accent=mix(accent,vec3(.114,.826,.632),step(.415,f));
      accent=mix(accent,ivory,step(.531,f));
      float fill=1.-smoothstep(.584-aa,.584+aa,f);
      diffuseColor.rgb=mix(diffuseColor.rgb,accent,fill*smoothstep(-aa,aa,f));
      diffuseColor.rgb=mix(diffuseColor.rgb,soot,.86*(1.-smoothstep(.22,.234,vPanel.y)));
      float pin=abs(abs(vPanel.x)-.533-.08*axis);
      if(axis<-.37 && vPanel.y>.56) {
        diffuseColor.rgb=mix(diffuseColor.rgb,ivory,1.-smoothstep(.02-aa,.02+aa,pin));
      }
    }else{
      // Topographic enamel. Narrow nested lines drift over a dark lower
      // panel and a metallic ridge picks up the actual environment light.
      float d=.724*axis+.211*side-1.64*vPanel.y;
      float u=sin(4.2*d+sin(7.*side))*.5+.36*cos(axis*6.19+5.73*vPanel.y);
      float w=clamp(fwidth(u)*.59,.003,.7);
      float band=smoothstep(-.891,-.86,d);
      float ridge=abs(fract(u*4.5+.5)-.5)/4.5;
      float gain=(1.-smoothstep(.007-w,.007+w,ridge))*(1.-smoothstep(.035,.142,w));
      diffuseColor.rgb*=mix(1.,.154,band);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.939,.595,.178),gain*band*.85);
      diffuseColor.rgb=mix(diffuseColor.rgb,ivory,1.-smoothstep(.016,.027,abs(d+.861)));
    }
  }
`

// Project the same artwork from either side of the centre plane. The
// asymmetric lettering is always readable, including above the nose.
export const works=`
  if(uCarStyle>4.5 && uCarStyle<5.5 && uWrap<.5 && vGlass<.5){
    float x=abs(vPanel.x),z=vPanel.z,h=vPanel.y;
    vec3 ink=vec3(.008,.018,.039),ice=vec3(.894,.947,.952);
    vec3 electrical=vec3(.046,.806,.711);
    float face=-sign(vPanel.x);
    float glyph=0.,accent=0.;
    float sweep=h-.47+.209*z+.179*x;
    float w=clamp(fwidth(sweep)*.67,.002,.029);
    if (vRegion>2.5) {
      if (vRegion<3.5) {
        // Rear flap. Its trailing edge slopes up towards the fences.
        float run=h-x*x*.082;
        glyph=stencil(vec2(vPanel.x/1.005,(run-1.046)/.147),178.,875.)*float(gl_FrontFacing);
        diffuseColor.rgb=mix(ink,electrical,1.-smoothstep(.005,.011+w,abs(run-.982)));
      }else{
        float rise=h-.54*z+.267;
        diffuseColor.rgb=mix(ink,diffuseColor.rgb,smoothstep(-w,w,rise));
        accent=1.-smoothstep(.007,.012+w,abs(rise-.025));
        glyph=stencil(vec2((z-2.034)*face/.232,(h-1.021)/.169),0.,139.);
      }
    }else if(vRegion>.5&&vRegion<1.5){
      // Rising cutline below the radiator inlets and two fine keylines.
      float b=sweep-.242*z+.068*z*z-.064;
      diffuseColor.rgb=mix(ink,diffuseColor.rgb,smoothstep(-w,w,b-.161));
      float pip=abs(b-.172);
      accent=1.-smoothstep(.009-w,.009+w,pip);
      diffuseColor.rgb=mix(diffuseColor.rgb,ice,1.-smoothstep(.003-w,.003+w,abs(b-.207)));
      if(h<.625&&x>.478){
        float axis=h+.093*z;
        glyph=stencil(vec2((z-.091)*face/.712,(axis-.481)/.117),178.,875.);
        glyph+=stencil(vec2((z-.082)*face/.432,(axis-.402)/.048),893.,1806.);
      }
    }else if(vRegion>1.5){
      float b=h+.504*z-1.37;
      diffuseColor.rgb=mix(diffuseColor.rgb,ink,smoothstep(.147-w,.147+w,b));
      accent=1.-smoothstep(.013-w,.013+w,abs(b-.114));
      if(h>.767)glyph=stencil(vec2((z-1.28)*face/.373,(h-.978)/.226),0.,139.);
    }else if(z<-.423 && x<.365 && h>.297){
      float d=x-.044-.057*(z+1.78);
      w=clamp(fwidth(d),.001,.011);
      diffuseColor.rgb=mix(ink,diffuseColor.rgb,smoothstep(.023-w,.023+w,d));
      accent=1.-smoothstep(.005-w,.005+w,abs(d-.036));
      glyph=stencil(vec2(-vPanel.x/.182,(z+1.113)/.347),0.,139.);
    }else if(x>.912 && z< -1.63) {
      diffuseColor.rgb=mix(ink,diffuseColor.rgb,smoothstep(.096,.11,h-.75*(z+2.18)));
    }
    diffuseColor.rgb=mix(diffuseColor.rgb,electrical,accent);
    diffuseColor.rgb=mix(diffuseColor.rgb,ice,min(1.,glyph));
  }
`
