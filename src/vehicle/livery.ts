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
